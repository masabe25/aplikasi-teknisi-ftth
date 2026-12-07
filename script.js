/**
 * Aplikasi Redaman FTTH - Simulator Link Budget End-to-End
 * Teknologi: Vanilla JavaScript (tanpa framework)
 *
 * Aturan (T-019 + T-021 koreksi konstanta Telkom):
 * - Input Daya OLT (dBm)
 * - Rumus Kabel = (Jarak / 1000) * 0.35 dB/km
 * - Sambungan = Jumlah Sambungan * 0.10 dB
 * - Adapter   = Jumlah Adapter * 0.20 dB
 * - Patchcord = Jumlah Patchcord * 0.25 dB
 * - Splitter  = 1:2=3.70, 1:4=7.25, 1:8=10.38, 1:16=14.10, 1:32=17.45
 * - Akumulasi: Daya Saat Ini = Daya OLT; tiap jalur: loss -> Daya Saat Ini -= loss
 * - Hasil: Total Loss + Daya Akhir Pelanggan (OLT - Total Loss)
 * - Warna merah jika < -27 dBm, hijau jika aman
 */

(function () {
  'use strict';

  // -----------------------------
  // Konstanta (T-021: Koreksi standar Telkom)
  // -----------------------------
  var CABLE_LOSS_PER_KM = 0.35; // dB/km
  var SPLICE_LOSS = 0.10;       // dB/titik (sambungan/splice)
  var ADAPTER_LOSS = 0.20;      // dB/buah (konektor/adapter)
  var PATCHCORD_LOSS = 0.25;    // dB (SC/UPC)
  var ONT_SENSITIVITY_DBM = -27; // ambang aman
  var DEFAULT_OLT_DBM = 5;

  var SPLITTER_LOSS = {
    'tanpa': 0,
    '1:2': 3.70,
    '1:4': 7.25,
    '1:8': 10.38,
    '1:16': 14.10,
    '1:32': 17.45
  };

  var JENIS_KABEL_OPTIONS = [
    { value: 'feeder', label: 'Feeder' },
    { value: 'distribusi', label: 'Distribusi' },
    { value: 'dropcore', label: 'Dropcore' },
    { value: 'tanpa', label: 'Tanpa / Tidak ada' }
  ];

  // Default contoh (disesuaikan dengan rumus baru)
  var DEFAULT_JALUR = [
    { nama: 'Jalur 1 (Feeder)',     jenisKabel: 'feeder',     jarak: 2000, sambungan: 2, adapter: 0, patchcord: 0, splitter: 'tanpa' },
    { nama: 'Jalur 2',              jenisKabel: 'tanpa',      jarak: 0,    sambungan: 2, adapter: 0, patchcord: 0, splitter: 'tanpa' },
    { nama: 'Jalur 3',              jenisKabel: 'tanpa',      jarak: 0,    sambungan: 0, adapter: 2, patchcord: 1, splitter: '1:4'  },
    { nama: 'Jalur 4 (Distribusi)', jenisKabel: 'distribusi', jarak: 500,  sambungan: 2, adapter: 0, patchcord: 0, splitter: '1:8'  },
    { nama: 'Jalur 5 (Pelanggan)',  jenisKabel: 'tanpa',      jarak: 0,    sambungan: 0, adapter: 0, patchcord: 0, splitter: 'tanpa' }
  ];

  // -----------------------------
  // State
  // -----------------------------
  var jalurList = [];
  var nextId = 1;

  // -----------------------------
  // Util
  // -----------------------------
  function $(id) { return document.getElementById(id); }
  function toNumber(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function formatNum(n) { return round2(toNumber(n, 0)).toFixed(2); }
  function formatDbm(n) {
    var v = round2(toNumber(n, 0));
    return (v > 0 ? '+' : '') + v.toFixed(2) + ' dBm';
  }
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function uid() { return nextId++; }

  // -----------------------------
  // DOM refs
  // -----------------------------
  var oltPresetEl = $('olt-preset');
  var oltPowerEl = $('olt-power');
  var oltDefaultBtn = $('btn-olt-default');

  var container = $('jalur-container');
  var addBtn = $('btn-add-jalur');
  var hitungBtn = $('btn-hitung');
  var resetBtn = $('btn-reset');
  var errorEl = $('form-error');

  var resultSection = $('result-section');
  var resultListEl = $('result-list');
  var visualizationEl = $('visualization');

  var summaryOltEl = $('summary-olt');
  var summaryTotalLossEl = $('summary-total-loss');
  var summaryFinalPowerEl = $('summary-final-power');
  var summaryStatusEl = $('summary-status');
  var summaryFinalCardEl = $('summary-final-card');
  var finalPowerTopEl = $('final-power-top');
  var totalLossBottomEl = $('total-loss-bottom');
  var finalPowerBottomEl = $('final-power-bottom');
  var finalPowerBottomWrapEl = $('final-power-bottom-wrap');
  var sensitivityNoteEl = $('sensitivity-note');

  var confirmModal = $('confirm-modal');
  var confirmBackdrop = $('confirm-backdrop');
  var confirmMessageEl = $('confirm-message');
  var btnBatal = $('btn-batal');
  var btnYaTest = $('btn-ya-test');
  var loadingOverlay = $('loading-overlay');

  if (!container) return;

  // -----------------------------
  // Data helpers
  // -----------------------------
  function makeJalur(data) {
    return {
      id: uid(),
      nama: data && data.nama ? data.nama : 'Jalur Baru',
      jenisKabel: data && data.jenisKabel ? data.jenisKabel : 'tanpa',
      jarak: data && data.jarak !== undefined ? data.jarak : 0,
      sambungan: data && data.sambungan !== undefined ? data.sambungan : 0,
      adapter: data && data.adapter !== undefined ? data.adapter : 0,
      patchcord: data && data.patchcord !== undefined ? data.patchcord : 0,
      splitter: data && data.splitter ? data.splitter : 'tanpa'
    };
  }

  function setDefaults() {
    jalurList = DEFAULT_JALUR.map(function (d) { return makeJalur(d); });
  }

  // -----------------------------
  // OLT
  // -----------------------------
  function syncOltPresetToInput() {
    var v = oltPresetEl.value;
    if (v === 'custom') return;
    oltPowerEl.value = String(toNumber(v, DEFAULT_OLT_DBM));
  }

  function syncOltInputToPreset() {
    var val = String(oltPowerEl.value);
    var match = Array.from(oltPresetEl.options).find(function (o) { return o.value === val; });
    oltPresetEl.value = match ? val : 'custom';
  }

  function setOltDefault() {
    oltPresetEl.value = '5';
    oltPowerEl.value = '5';
  }

  // -----------------------------
  // Render jalur
  // -----------------------------
  function renderJalurList() {
    container.innerHTML = jalurList.map(function (jalur, index) {
      var nomor = index + 1;
      var kabelOptions = JENIS_KABEL_OPTIONS.map(function (opt) {
        var sel = jalur.jenisKabel === opt.value ? ' selected' : '';
        return '<option value="' + escapeHtml(opt.value) + '"' + sel + '>' + escapeHtml(opt.label) + '</option>';
      }).join('');

      var splitterOptions = Object.keys(SPLITTER_LOSS).map(function (key) {
        var sel = jalur.splitter === key ? ' selected' : '';
        var label = key === 'tanpa' ? 'Tanpa' : key + ' (' + formatNum(SPLITTER_LOSS[key]) + ' dB)';
        return '<option value="' + escapeHtml(key) + '"' + sel + '>' + escapeHtml(label) + '</option>';
      }).join('');

      return '' +
        '<div class="jalur-card" data-jalur-id="' + jalur.id + '">' +
          '<div class="jalur-card-header">' +
            '<div class="jalur-card-title-wrap">' +
              '<span class="jalur-badge">Jalur ' + nomor + '</span>' +
              '<span class="jalur-name-preview">' + escapeHtml(jalur.nama || ('Jalur ' + nomor)) + '</span>' +
            '</div>' +
            '<button type="button" class="btn-icon-remove" data-action="hapus-jalur" data-id="' + jalur.id + '" aria-label="Hapus Jalur ' + nomor + '" title="Hapus jalur">Ã—</button>' +
          '</div>' +
          '<div class="jalur-grid">' +
            fieldText('nama', jalur.id, 'Nama Jalur', jalur.nama, 'Contoh: Feeder / Distribusi / Pelanggan') +
            fieldSelect('jenisKabel', jalur.id, 'Jenis Kabel', kabelOptions) +
            fieldNumber('jarak', jalur.id, 'Jarak (meter)', jalur.jarak, 0, 1, '0') +
            fieldNumber('sambungan', jalur.id, 'Jumlah Sambungan (splice)', jalur.sambungan, 0, 1, '0') +
            fieldNumber('adapter', jalur.id, 'Jumlah Adapter', jalur.adapter, 0, 1, '0') +
            fieldNumber('patchcord', jalur.id, 'Jumlah Patchcord', jalur.patchcord, 0, 1, '0') +
            fieldSelect('splitter', jalur.id, 'Splitter', splitterOptions) +
          '</div>' +
        '</div>';
    }).join('');
  }

  function fieldText(field, id, label, value, placeholder) {
    return '<div class="form-group">' +
      '<label for="' + field + '-' + id + '">' + escapeHtml(label) + '</label>' +
      '<input type="text" id="' + field + '-' + id + '" data-field="' + field + '" data-id="' + id + '" value="' + escapeHtml(value) + '" placeholder="' + escapeHtml(placeholder || '') + '" />' +
    '</div>';
  }

  function fieldNumber(field, id, label, value, min, step, placeholder) {
    return '<div class="form-group">' +
      '<label for="' + field + '-' + id + '">' + escapeHtml(label) + '</label>' +
      '<input type="number" id="' + field + '-' + id + '" data-field="' + field + '" data-id="' + id + '" min="' + min + '" step="' + step + '" value="' + escapeHtml(String(value)) + '" placeholder="' + escapeHtml(placeholder || '') + '" inputmode="decimal" />' +
    '</div>';
  }

  function fieldSelect(field, id, label, optionsHtml) {
    return '<div class="form-group">' +
      '<label for="' + field + '-' + id + '">' + escapeHtml(label) + '</label>' +
      '<select id="' + field + '-' + id + '" data-field="' + field + '" data-id="' + id + '">' + optionsHtml + '</select>' +
    '</div>';
  }

  // -----------------------------
  // Mutations
  // -----------------------------
  function addJalur() {
    var n = jalurList.length + 1;
    jalurList.push(makeJalur({ nama: 'Jalur ' + n, jenisKabel: 'tanpa', jarak: 0, sambungan: 0, adapter: 0, patchcord: 0, splitter: 'tanpa' }));
    renderJalurList();
  }

  function removeJalur(id) {
    if (jalurList.length <= 1) {
      showError('Minimal harus ada 1 jalur.');
      return;
    }
    jalurList = jalurList.filter(function (j) { return j.id !== id; });
    clearError();
    renderJalurList();
  }

  function updateJalur(id, field, value) {
    var item = jalurList.find(function (j) { return j.id === id; });
    if (!item) return;
    if (field === 'nama' || field === 'jenisKabel' || field === 'splitter') {
      item[field] = value;
    } else {
      item[field] = toNumber(value, 0);
    }
    if (field === 'nama') {
      var card = container.querySelector('.jalur-card[data-jalur-id="' + id + '"] .jalur-name-preview');
      if (card) card.textContent = value || 'Tanpa nama';
    }
  }

  // -----------------------------
  // Validation
  // -----------------------------
  function clearError() {
    if (errorEl) errorEl.textContent = '';
    container.querySelectorAll('.input-invalid').forEach(function (el) { el.classList.remove('input-invalid'); });
    oltPowerEl.classList.remove('input-invalid');
  }
  function showError(message, el) {
    if (errorEl) errorEl.textContent = message;
    if (el) {
      el.classList.add('input-invalid');
      el.focus();
      if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
  function getInput(id, field) {
    return container.querySelector('[data-id="' + id + '"][data-field="' + field + '"]');
  }
  function isFiniteNum(v) { return typeof v === 'number' && Number.isFinite(v); }
  function isIntNonNeg(v) { return isFiniteNum(v) && v >= 0 && Math.floor(v) === v; }

  function validate() {
    clearError();

    var olt = toNumber(oltPowerEl.value, NaN);
    if (!Number.isFinite(olt)) {
      showError('Daya OLT harus berupa angka (dBm).', oltPowerEl);
      return null;
    }
    // batas wajar (tidak memaksa spesifikasi vendor, tapi mencegah input ngawur)
    if (olt < -20 || olt > 30) {
      showError('Daya OLT di luar rentang wajar (-20 s.d. 30 dBm).', oltPowerEl);
      return null;
    }

    if (!jalurList.length) {
      showError('Minimal harus ada 1 jalur.');
      return null;
    }

    for (var i = 0; i < jalurList.length; i++) {
      var j = jalurList[i];
      var label = 'Jalur ' + (i + 1);

      if (!j.nama || !String(j.nama).trim()) {
        showError(label + ': Nama jalur wajib diisi.', getInput(j.id, 'nama'));
        return null;
      }
      if (!isFiniteNum(j.jarak) || j.jarak < 0) {
        showError(label + ': Jarak harus angka >= 0.', getInput(j.id, 'jarak'));
        return null;
      }
      if (!isIntNonNeg(j.sambungan)) {
        showError(label + ': Jumlah sambungan harus bilangan bulat >= 0.', getInput(j.id, 'sambungan'));
        return null;
      }
      if (!isIntNonNeg(j.adapter)) {
        showError(label + ': Jumlah adapter harus bilangan bulat >= 0.', getInput(j.id, 'adapter'));
        return null;
      }
      if (!isIntNonNeg(j.patchcord)) {
        showError(label + ': Jumlah patchcord harus bilangan bulat >= 0.', getInput(j.id, 'patchcord'));
        return null;
      }
      if (!SPLITTER_LOSS.hasOwnProperty(j.splitter)) {
        showError(label + ': Tipe splitter tidak valid.', getInput(j.id, 'splitter'));
        return null;
      }
    }

    return { oltPower: round2(olt) };
  }

  // -----------------------------
  // Calculation (Link Budget / Akumulasi dBm)
  // -----------------------------
  function hitungJalur(jalur) {
    var jarak = toNumber(jalur.jarak, 0);
    var sambungan = toNumber(jalur.sambungan, 0);
    var adapter = toNumber(jalur.adapter, 0);
    var patchcord = toNumber(jalur.patchcord, 0);
    var splitterKey = jalur.splitter || 'tanpa';

    var kabel = (jarak / 1000) * CABLE_LOSS_PER_KM;
    var samb = sambungan * SPLICE_LOSS;
    var adapt = adapter * ADAPTER_LOSS;
    var patch = patchcord * PATCHCORD_LOSS;
    var split = SPLITTER_LOSS.hasOwnProperty(splitterKey) ? SPLITTER_LOSS[splitterKey] : 0;
    var total = kabel + samb + adapt + patch + split;

    return {
      id: jalur.id,
      nama: jalur.nama,
      jenisKabel: jalur.jenisKabel,
      jarak: jarak,
      sambungan: sambungan,
      adapter: adapter,
      patchcord: patchcord,
      splitter: splitterKey,
      kabelLoss: round2(kabel),
      sambunganLoss: round2(samb),
      adapterLoss: round2(adapt),
      patchcordLoss: round2(patch),
      splitterLoss: round2(split),
      totalLoss: round2(total)
    };
  }

  function hitungSemua(oltPower) {
    var details = [];
    var dayaSaatIni = toNumber(oltPower, 0);
    var totalLoss = 0;

    for (var i = 0; i < jalurList.length; i++) {
      var d = hitungJalur(jalurList[i]);
      var dayaSebelum = dayaSaatIni;
      dayaSaatIni = round2(dayaSaatIni - d.totalLoss);
      totalLoss = round2(totalLoss + d.totalLoss);
      d.dayaSebelum = round2(dayaSebelum);
      d.dayaSisa = round2(dayaSaatIni);
      details.push(d);
    }

    return {
      oltPower: round2(oltPower),
      details: details,
      totalLoss: round2(totalLoss),
      finalPower: round2(oltPower - totalLoss)
    };
  }

  // -----------------------------
  // Render result
  // -----------------------------
  function labelKabel(v) {
    var map = { feeder: 'Feeder', distribusi: 'Distribusi', dropcore: 'Dropcore', tanpa: 'Tanpa' };
    return map[v] || v;
  }

  function renderResult(result) {
    var isSafe = result.finalPower >= ONT_SENSITIVITY_DBM;

    summaryOltEl.textContent = formatDbm(result.oltPower);
    summaryTotalLossEl.textContent = formatNum(result.totalLoss) + ' dB';
    summaryFinalPowerEl.textContent = formatDbm(result.finalPower);
    summaryStatusEl.textContent = isSafe ? 'AMAN (>= -27 dBm)' : 'TIDAK AMAN (< -27 dBm)';
    summaryStatusEl.className = 'summary-status ' + (isSafe ? 'status-safe-text' : 'status-danger-text');
    summaryFinalCardEl.classList.toggle('is-safe', isSafe);
    summaryFinalCardEl.classList.toggle('is-danger', !isSafe);

    finalPowerTopEl.textContent = formatNum(result.finalPower);
    totalLossBottomEl.textContent = formatNum(result.totalLoss);
    finalPowerBottomEl.textContent = formatNum(result.finalPower);
    finalPowerBottomWrapEl.className = 'total-summary-value ' + (isSafe ? 'status-safe-text' : 'status-danger-text');
    sensitivityNoteEl.innerHTML = 'Batas sensitivitas ONT: <strong>' + formatNum(ONT_SENSITIVITY_DBM) + ' dBm</strong>. Daya akhir di bawah ' + formatNum(ONT_SENSITIVITY_DBM) + ' dBm ditandai <strong style="color:#C62828">merah (tidak aman)</strong>.';

    // Rincian per jalur
    resultListEl.innerHTML = result.details.map(function (d, i) {
      var parts = [];
      parts.push('Kabel: ' + formatNum(d.kabelLoss) + ' dB');
      parts.push('Sambungan: ' + formatNum(d.sambunganLoss) + ' dB');
      parts.push('Adapter: ' + formatNum(d.adapterLoss) + ' dB');
      parts.push('Patchcord: ' + formatNum(d.patchcordLoss) + ' dB');
      parts.push('Splitter: ' + formatNum(d.splitterLoss) + ' dB');

      var meta = [];
      if (d.jarak > 0) meta.push(d.jarak + ' m');
      if (d.jenisKabel && d.jenisKabel !== 'tanpa') meta.push(labelKabel(d.jenisKabel));
      if (d.sambungan > 0) meta.push('Sambungan ' + d.sambungan);
      if (d.adapter > 0) meta.push('Adapter ' + d.adapter);
      if (d.patchcord > 0) meta.push('Patchcord ' + d.patchcord);
      if (d.splitter && d.splitter !== 'tanpa') meta.push('Splitter ' + d.splitter);

      var safeRow = d.dayaSisa >= ONT_SENSITIVITY_DBM;
      return '' +
        '<div class="result-row">' +
          '<div class="result-row-main">' +
            '<div class="result-row-title">' +
              '<span class="result-index">' + (i + 1) + '</span>' +
              '<div>' +
                '<div class="result-name">' + escapeHtml(d.nama) + '</div>' +
                '<div class="result-meta">' + escapeHtml(meta.length ? meta.join(' â€¢ ') : 'Tidak ada komponen redaman') + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="result-row-metrics">' +
              '<div class="metric"><span class="metric-label">Loss Jalur</span><span class="metric-value loss">' + formatNum(d.totalLoss) + ' dB</span></div>' +
              '<div class="metric"><span class="metric-label">Daya Sisa</span><span class="metric-value ' + (safeRow ? 'status-safe-text' : 'status-danger-text') + '">' + formatDbm(d.dayaSisa) + '</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="result-row-accum">Daya masuk: <strong>' + formatDbm(d.dayaSebelum) + '</strong> â†’ setelah loss ' + formatNum(d.totalLoss) + ' dB â†’ <strong class="' + (safeRow ? 'status-safe-text' : 'status-danger-text') + '">' + formatDbm(d.dayaSisa) + '</strong></div>' +
          '<div class="result-row-breakdown">' + parts.map(function (p) { return '<span class="breakdown-chip">' + escapeHtml(p) + '</span>'; }).join('') + '</div>' +
        '</div>';
    }).join('');

    renderVisualization(result);
    resultSection.classList.remove('hidden');
  }

  function nodeColor(detail, index, total, finalPower) {
    var name = (detail.nama || '').toLowerCase();
    if (index === total - 1 || name.indexOf('pelanggan') >= 0 || name.indexOf('ont') >= 0) {
      return finalPower >= ONT_SENSITIVITY_DBM ? '#2E7D32' : '#D32F2F';
    }
    if (detail.splitter && detail.splitter !== 'tanpa') return '#1565C0';
    if (detail.sambungan > 0 && detail.jarak === 0 && detail.adapter === 0 && detail.patchcord === 0 && detail.splitter === 'tanpa') return '#EF6C00';
    if (detail.jenisKabel === 'distribusi') return '#7B1FA2';
    if (detail.jenisKabel === 'feeder') return '#00838F';
    if (detail.jenisKabel === 'dropcore') return '#546E7A';
    return '#607D8B';
  }

  function renderVisualization(result) {
    var details = result.details;
    if (!details.length) {
      visualizationEl.innerHTML = '<p class="viz-placeholder">Tidak ada data jalur.</p>';
      return;
    }

    // nodes: OLT + tiap jalur
    var nodes = [{ label: 'OLT', sub: formatDbm(result.oltPower), color: '#1565C0', power: result.oltPower }];
    details.forEach(function (d, i) {
      nodes.push({
        label: d.nama || ('Jalur ' + (i + 1)),
        sub: formatDbm(d.dayaSisa),
        loss: formatNum(d.totalLoss) + ' dB',
        color: nodeColor(d, i, details.length, result.finalPower),
        power: d.dayaSisa
      });
    });

    var count = nodes.length;
    var width = Math.max(760, count * 170);
    var height = 300;
    var padX = 80;
    var lineY = 120;
    var usable = width - (padX * 2);
    var step = count > 1 ? usable / (count - 1) : 0;

    var svg = [];
    svg.push('<svg class="viz-svg" viewBox="0 0 ' + width + ' ' + height + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Diagram link budget end-to-end">');
    svg.push('<line class="viz-line" x1="' + padX + '" y1="' + lineY + '" x2="' + (width - padX) + '" y2="' + lineY + '" />');

    nodes.forEach(function (n, i) {
      var cx = padX + (step * i);
      var r = (i === 0 || i === count - 1) ? 10 : 8;
      var name = n.label.length > 16 ? n.label.substring(0, 15) + 'â€¦' : n.label;
      svg.push('<line x1="' + cx + '" y1="' + (lineY - 12) + '" x2="' + cx + '" y2="' + (lineY + 12) + '" stroke="' + n.color + '" stroke-width="2" />');
      svg.push('<circle cx="' + cx + '" cy="' + lineY + '" r="' + r + '" fill="' + n.color + '" stroke="#FFFFFF" stroke-width="2" />');
      svg.push('<text class="viz-label" x="' + cx + '" y="' + (lineY - 28) + '" text-anchor="middle">' + escapeHtml(name) + '</text>');
      svg.push('<text class="viz-sub" x="' + cx + '" y="' + (lineY + 34) + '" text-anchor="middle" fill="' + (n.power < ONT_SENSITIVITY_DBM ? '#C62828' : '#2E7D32') + '">' + escapeHtml(n.sub) + '</text>');
      if (n.loss) {
        svg.push('<text class="viz-sub" x="' + cx + '" y="' + (lineY + 50) + '" text-anchor="middle">Loss ' + escapeHtml(n.loss) + '</text>');
      } else {
        svg.push('<text class="viz-sub" x="' + cx + '" y="' + (lineY + 50) + '" text-anchor="middle">Sumber</text>');
      }
    });

    svg.push('<text class="viz-sub" x="' + padX + '" y="' + (height - 10) + '" text-anchor="middle">OLT</text>');
    svg.push('<text class="viz-sub" x="' + (width - padX) + '" y="' + (height - 10) + '" text-anchor="middle">Pelanggan</text>');
    svg.push('</svg>');

    var cards = [];
    cards.push('<div class="node-list" style="min-width:' + width + 'px">');
    nodes.forEach(function (n, i) {
      var isLast = i === nodes.length - 1;
      cards.push(
        '<div class="node-card">' +
          '<div class="node-dot" style="background:' + n.color + ';"></div>' +
          '<div class="node-name">' + escapeHtml(n.label) + '</div>' +
          '<div class="node-meta">' + (i === 0 ? 'Daya awal' : ('Setelah Jalur ' + i)) + '</div>' +
          '<div class="node-loss ' + (n.power < ONT_SENSITIVITY_DBM ? 'status-danger-text' : 'status-safe-text') + '">' + escapeHtml(n.sub) + '</div>' +
          (n.loss ? '<div class="node-meta">Loss: ' + escapeHtml(n.loss) + '</div>' : '<div class="node-meta">' + (isLast ? 'Titik akhir' : 'Input OLT') + '</div>') +
        '</div>'
      );
    });
    cards.push('</div>');

    visualizationEl.innerHTML = svg.join('') + cards.join('');
  }

  // -----------------------------
  // Modal / loading
  // -----------------------------
  function openConfirm(message) {
    confirmMessageEl.textContent = message;
    confirmModal.classList.remove('hidden');
  }
  function closeConfirm() { confirmModal.classList.add('hidden'); }
  function showLoading() { loadingOverlay.classList.remove('hidden'); loadingOverlay.setAttribute('aria-hidden', 'false'); }
  function hideLoading() { loadingOverlay.classList.add('hidden'); loadingOverlay.setAttribute('aria-hidden', 'true'); }

  // -----------------------------
  // Actions
  // -----------------------------
  function onHitung() {
    var v = validate();
    if (!v) return;

    var lines = [];
    lines.push('Apakah data link budget sudah benar?');
    lines.push('');
    lines.push('Daya OLT: ' + formatDbm(v.oltPower));
    lines.push('Jumlah jalur: ' + jalurList.length);
    jalurList.forEach(function (j, i) {
      lines.push('- Jalur ' + (i + 1) + ': ' + (j.nama || '-') + ' (jarak ' + toNumber(j.jarak, 0) + ' m)');
    });
    lines.push('');
    lines.push('Klik "Ya / Test" untuk menghitung sisa daya end-to-end.');
    openConfirm(lines.join('\n'));
  }

  function runHitung() {
    var v = validate();
    if (!v) { closeConfirm(); return; }
    closeConfirm();
    showLoading();
    window.setTimeout(function () {
      try {
        var result = hitungSemua(v.oltPower);
        renderResult(result);
      } finally {
        hideLoading();
        if (resultSection && !resultSection.classList.contains('hidden')) {
          resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    }, 350);
  }

  function resetAll() {
    closeConfirm();
    hideLoading();
    clearError();
    setOltDefault();
    setDefaults();
    renderJalurList();
    summaryOltEl.textContent = '+0.00 dBm';
    summaryTotalLossEl.textContent = '0.00 dB';
    summaryFinalPowerEl.textContent = '0.00 dBm';
    summaryStatusEl.textContent = '-';
    summaryStatusEl.className = 'summary-status';
    summaryFinalCardEl.classList.remove('is-safe', 'is-danger');
    finalPowerTopEl.textContent = '0.00';
    totalLossBottomEl.textContent = '0.00';
    finalPowerBottomEl.textContent = '0.00';
    finalPowerBottomWrapEl.className = 'total-summary-value';
    resultListEl.innerHTML = '';
    visualizationEl.innerHTML = '<p class="viz-placeholder">Hasil visualisasi akan muncul di sini setelah perhitungan.</p>';
    resultSection.classList.add('hidden');
  }

  // -----------------------------
  // Events
  // -----------------------------
  function bindEvents() {
    oltPresetEl.addEventListener('change', syncOltPresetToInput);
    oltPowerEl.addEventListener('input', syncOltInputToPreset);
    oltDefaultBtn.addEventListener('click', function () { setOltDefault(); });

    addBtn.addEventListener('click', function () { addJalur(); });

    container.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action="hapus-jalur"]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-id'));
      if (!Number.isFinite(id)) return;
      removeJalur(id);
    });

    container.addEventListener('input', function (e) {
      var t = e.target;
      var id = Number(t.getAttribute('data-id'));
      var field = t.getAttribute('data-field');
      if (!Number.isFinite(id) || !field) return;
      var val = (t.type === 'number') ? toNumber(t.value, 0) : t.value;
      updateJalur(id, field, val);
    });

    container.addEventListener('change', function (e) {
      var t = e.target;
      var id = Number(t.getAttribute('data-id'));
      var field = t.getAttribute('data-field');
      if (!Number.isFinite(id) || !field) return;
      var val = (t.type === 'number') ? toNumber(t.value, 0) : t.value;
      updateJalur(id, field, val);
    });

    hitungBtn.addEventListener('click', onHitung);
    resetBtn.addEventListener('click', resetAll);

    btnBatal.addEventListener('click', closeConfirm);
    confirmBackdrop.addEventListener('click', closeConfirm);
    btnYaTest.addEventListener('click', runHitung);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !confirmModal.classList.contains('hidden')) closeConfirm();
    });
  }

  // -----------------------------
  // Init
  // -----------------------------
  function init() {
    bindEvents();
    resetAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();


