/* Crypto Tax CSV Preflight — 纯逻辑引擎（零依赖，浏览器 + Node 通用）
 * 只做数据体检与标准化，不提供税务建议，不代报税。
 * 用法（浏览器）: <script src="engine.js"></script> -> window.TaxCSVEngine
 * 用法（Node）: const E = require('./engine.js')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TaxCSVEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MAX_ROWS = 200000; // 防卡死，超过提示分批

  // ---------- CSV 解析（支持引号、逗号、CRLF、BOM） ----------
  function parseCSV(text) {
    if (!text) return { headers: [], rows: [], error: 'empty' };
    text = text.replace(/^\uFEFF/, '');
    var rows = [], field = '', row = [], inQ = false, i, c, n = text.length;
    for (i = 0; i < n; i++) {
      c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += c;
      } else if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') {
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else if (c === '\r') { /* skip */ }
      else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    if (!rows.length) return { headers: [], rows: [], error: 'empty' };
    var headers = rows.shift().map(function (h) { return String(h).trim(); });
    var out = [];
    for (i = 0; i < rows.length && out.length < MAX_ROWS; i++) {
      var r = rows[i];
      if (r.length === 1 && r[0].trim() === '') continue;
      var o = {};
      for (var j = 0; j < headers.length; j++) o[headers[j]] = (r[j] !== undefined ? r[j] : '').trim();
      out.push(o);
    }
    return { headers: headers, rows: out, truncated: rows.length > MAX_ROWS };
  }

  // ---------- 列名识别 ----------
  var ALIASES = {
    date: ['timestamp', 'date', 'time', 'date (utc)', 'time (utc)', 'utc time', 'datetime', 'created at', 'date/time'],
    type: ['transaction type', 'type', 'operation', 'side', 'trade type', 'action', 'transaction', 'activity'],
    asset: ['asset', 'currency', 'symbol', 'coin', 'asset type', 'ticker'],
    qty: ['quantity', 'amount', 'qty', 'volume', 'size', 'units', 'amount (asset)'],
    price: ['price', 'unit price', 'price usd', 'price (usd)', 'rate', 'price per unit', 'unitprice'],
    fee: ['fee', 'fees', 'fee amount', 'commission', 'fee (usd)', 'fee currency amount'],
    total: ['total', 'value', 'cost', 'proceeds', 'total (usd)', 'amount (usd)', 'value (usd)']
  };

  function normHeader(h) {
    return String(h || '').toLowerCase().replace(/\s+/g, ' ').replace(/[_\-]/g, ' ').trim();
  }

  function mapColumns(headers) {
    var norm = headers.map(normHeader);
    var map = {};
    Object.keys(ALIASES).forEach(function (key) {
      var found = null;
      for (var a = 0; a < ALIASES[key].length && !found; a++) {
        var idx = norm.indexOf(ALIASES[key][a]);
        if (idx >= 0) found = headers[idx];
      }
      if (!found) {
        // 宽松匹配：表头包含关键字
        for (var k = 0; k < ALIASES[key].length && !found; k++) {
          for (var h = 0; h < norm.length; h++) {
            if (norm[h].indexOf(ALIASES[key][k]) >= 0 && !Object.values(map).includes(headers[h])) { found = headers[h]; break; }
          }
        }
      }
      map[key] = found || null;
    });
    return map;
  }

  function detectFormat(headers) {
    var norm = headers.map(normHeader);
    var set = {};
    norm.forEach(function (h) { set[h] = 1; });
    if (set['transaction type'] && set['timestamp']) return 'coinbase';
    if (set['date'] && set['type'] && set['asset']) return 'binance';
    if (set['time (utc)'] || set['txid']) return 'kraken';
    if (set['trade type'] || set['pair']) return 'kucoin';
    if (set['date (utc)'] || set['operation']) return 'gemini';
    var m = mapColumns(headers);
    return (m.date && m.type && m.asset && m.qty) ? 'generic' : 'unknown';
  }

  // ---------- 字段标准化 ----------
  function fnum(x) {
    if (x === null || x === undefined) return 0;
    x = String(x).trim().replace(/,/g, '').replace(/\$/g, '').replace(/\s/g, '');
    if (x === '' || x === '-' || x === 'N/A') return 0;
    var n = parseFloat(x);
    return isNaN(n) ? NaN : n;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function normDate(s) {
    if (!s) return { date: '', ok: false };
    s = String(s).trim().replace('T', ' ').replace(/Z$/, '').replace(/\.\d+/, '');
    var m, y, mo, d, hh, mm, ss;
    m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      y = +m[1]; mo = +m[2]; d = +m[3]; hh = +(m[4] || 0); mm = +(m[5] || 0); ss = +(m[6] || 0);
      if (mo > 12 && d <= 12) { var t = mo; mo = d; d = t; } // 兼容 DD/MM 被误读
      return { date: y + '-' + pad(mo) + '-' + pad(d) + ' ' + pad(hh) + ':' + pad(mm) + ':' + pad(ss), ok: true };
    }
    m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[ ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      // 美国格式 MM/DD/YYYY（Koinly/Coinbase 常见）
      mo = +m[1]; d = +m[2]; y = +m[3]; hh = +(m[4] || 0); mm = +(m[5] || 0); ss = +(m[6] || 0);
      if (mo > 12) { var t2 = mo; mo = d; d = t2; }
      return { date: y + '-' + pad(mo) + '-' + pad(d) + ' ' + pad(hh) + ':' + pad(mm) + ':' + pad(ss), ok: true };
    }
    m = s.match(/^(\d{4})(\d{2})(\d{2})/);
    if (m) return { date: m[1] + '-' + m[2] + '-' + m[3] + ' 00:00:00', ok: true };
    return { date: s, ok: false };
  }

  var TYPE_MAP = {
    'buy': 'BUY', 'sell': 'SELL', 'receive': 'TRANSFER_IN', 'deposit': 'TRANSFER_IN',
    'withdrawal': 'TRANSFER_OUT', 'withdraw': 'TRANSFER_OUT', 'send': 'TRANSFER_OUT',
    'transfer': 'TRANSFER', 'transfer in': 'TRANSFER_IN', 'transfer out': 'TRANSFER_OUT',
    'staking income': 'INCOME', 'staking': 'INCOME', 'reward': 'INCOME', 'interest': 'INCOME',
    'airdrop': 'INCOME', 'income': 'INCOME', 'mining': 'INCOME', 'fork': 'INCOME',
    'trade': 'TRADE', 'convert': 'TRADE', 'conversion': 'TRADE', 'exchange': 'TRADE',
    'fee': 'FEE', 'refund': 'REFUND'
  };

  function normType(t) {
    var k = String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (TYPE_MAP[k]) return TYPE_MAP[k];
    if (k.indexOf('buy') >= 0) return 'BUY';
    if (k.indexOf('sell') >= 0) return 'SELL';
    if (k.indexOf('deposit') >= 0 || k.indexOf('receive') >= 0) return 'TRANSFER_IN';
    if (k.indexOf('withdraw') >= 0 || k.indexOf('send') >= 0) return 'TRANSFER_OUT';
    if (k.indexOf('staking') >= 0 || k.indexOf('reward') >= 0 || k.indexOf('interest') >= 0) return 'INCOME';
    return 'UNKNOWN';
  }

  function normalizeRow(raw, map, source) {
    var d = normDate(map.date ? raw[map.date] : '');
    var type = normType(map.type ? raw[map.type] : '');
    var asset = String(map.asset ? raw[map.asset] : '').trim().toUpperCase();
    var qty = fnum(map.qty ? raw[map.qty] : '');
    var price = fnum(map.price ? raw[map.price] : '');
    var fee = fnum(map.fee ? raw[map.fee] : '');
    var total = map.total ? fnum(raw[map.total]) : NaN;
    return {
      date: d.date, dateOk: d.ok, type: type, asset: asset,
      qty: qty, price: price, fee: fee, total: total,
      source: source, raw: raw
    };
  }

  // ---------- 体检 ----------
  function rowKey(r) {
    return [r.date, r.type, r.asset, r.qty, r.price, r.fee, r.source].join('|');
  }

  function preflightFiles(files) {
    // files: [{name, text}]
    var all = [], perFile = [], dupRows = 0, issues = [], start = Date.now();
    files.forEach(function (f) {
      var parsed = parseCSV(f.text);
      var headers = parsed.headers;
      var format = detectFormat(headers);
      var map = mapColumns(headers);
      if (parsed.error || !headers.length) {
        perFile.push({ name: f.name, format: 'error', rows: 0, error: '无法解析（空文件或不是 CSV）' });
        issues.push({ level: 'error', file: f.name, msg: '无法解析（空文件或不是 CSV）' });
        return;
      }
      if (!map.date || !map.type || !map.asset || !map.qty) {
        issues.push({ level: 'error', file: f.name, msg: '缺少必要列（日期/类型/资产/数量），需要手工映射或改用模板' });
      }
      var seen = {}, dupThis = 0, missingPrice = 0, unknown = 0, badDate = 0, transfer = 0;
      var assets = {}, minD = '', maxD = '';
      var src = (f.name || 'file').replace(/\.csv$/i, '');
      parsed.rows.forEach(function (raw, idx) {
        var r = normalizeRow(raw, map, src);
        // 完全重复行（同一文件内）丢弃
        var k = rowKey(r);
        if (seen[k]) { dupThis++; return; }
        seen[k] = 1;
        all.push(r);
        if (r.asset) assets[r.asset] = 1;
        if (!r.dateOk) badDate++;
        else {
          if (!minD || r.date < minD) minD = r.date;
          if (!maxD || r.date > maxD) maxD = r.date;
        }
        if (r.type === 'UNKNOWN') unknown++;
        if (r.type === 'TRANSFER_IN' || r.type === 'TRANSFER_OUT' || r.type === 'TRANSFER') transfer++;
        if ((r.type === 'BUY' || r.type === 'SELL' || r.type === 'TRADE') && !(r.price > 0)) missingPrice++;
        if (isNaN(r.qty) || isNaN(r.price) || isNaN(r.fee)) {
          issues.push({ level: 'warn', file: f.name, row: idx + 2, msg: '数量/价格/手续费不是数字，已按 0 处理' });
        }
      });
      dupRows += dupThis;
      var p = {
        name: f.name, format: format, columns: map,
        rows: parsed.rows.length, uniqueRows: parsed.rows.length - dupThis,
        duplicates: dupThis, assets: Object.keys(assets).length,
        dateRange: minD ? [minD, maxD] : null,
        missingPrice: missingPrice, unknownType: unknown, badDate: badDate,
        transfers: transfer,
        skippedByCap: parsed.truncated
      };
      perFile.push(p);
      if (dupThis) issues.push({ level: 'info', file: f.name, msg: '发现 ' + dupThis + ' 行完全重复（同一文件内），导出时自动去重' });
      if (missingPrice) issues.push({ level: 'warn', file: f.name, msg: missingPrice + ' 笔买卖缺单价/单价为 0 → 成本基础会算错' });
      if (unknown) issues.push({ level: 'warn', file: f.name, msg: unknown + ' 行交易类型无法识别（会打印在 warnings）' });
      if (badDate) issues.push({ level: 'warn', file: f.name, msg: badDate + ' 行日期格式无法识别' });
      if (transfer) issues.push({ level: 'info', file: f.name, msg: transfer + ' 笔转入/转出：需链上记录才能接上成本基础' });
      if (parsed.truncated) issues.push({ level: 'warn', file: f.name, msg: '超过 ' + MAX_ROWS + ' 行，已截断，请拆分文件' });
    });

    // 跨文件疑似重复（同日期+类型+资产+数量+价格+手续费）
    var cross = 0, sigSeen = {};
    all.forEach(function (r) {
      var s = [r.date, r.type, r.asset, r.qty, r.price, r.fee].join('|');
      if (sigSeen[s] && sigSeen[s] !== r.source) cross++;
      sigSeen[s] = r.source;
    });
    if (cross) issues.push({ level: 'warn', file: '(多文件)', msg: '跨交易所发现 ' + cross + ' 组完全相同的交易，可能是转移/重复导出，需人工确认' });

    // 就绪度评分（0-100，规则透明）
    var totalUnique = all.length;
    var penalty = 0;
    if (perFile.some(function (p) { return p.format === 'error' || p.format === 'unknown'; })) penalty += 25;
    perFile.forEach(function (p) {
      if (p.unknownType) penalty += Math.min(15, p.unknownType * 3);
      if (p.missingPrice) penalty += Math.min(20, p.missingPrice * 2);
      if (p.badDate) penalty += Math.min(15, p.badDate * 2);
    });
    if (cross) penalty += 5;
    var score = Math.max(0, 100 - penalty);
    var grade = score >= 90 ? 'A（可直接导入）' : score >= 70 ? 'B（少量问题，建议修）' : score >= 40 ? 'C（问题较多，需清洗）' : 'D（不建议直接导入）';

    var elapsed = Date.now() - start;
    return {
      generatedAt: new Date().toISOString(),
      files: perFile.length, perFile: perFile, totalRows: totalUnique,
      duplicatesRemoved: dupRows, crossFileSuspects: cross,
      assets: Object.keys(all.reduce(function (a, r) { if (r.asset) a[r.asset] = 1; return a; }, {})).length,
      score: score, grade: grade, issues: issues,
      rows: all, elapsedMs: elapsed
    };
  }

  function toNormalizedCSV(rows) {
    var q = function (v) {
      v = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    var out = ['date,type,asset,qty,price,fee,source'];
    rows.forEach(function (r) {
      out.push([q(r.date), q(r.type), q(r.asset), q(r.qty), q(r.price), q(r.fee), q(r.source)].join(','));
    });
    return out.join('\n') + '\n';
  }

  function preflightText(rep) {
    var L = [];
    L.push('加密报税 CSV 体检报告');
    L.push('生成时间: ' + rep.generatedAt);
    L.push('文件数: ' + rep.files + ' ｜ 有效行数: ' + rep.totalRows + ' ｜ 资产种类: ' + rep.assets);
    L.push('就绪度: ' + rep.score + '/100 — ' + rep.grade);
    L.push('自动去重: ' + rep.duplicatesRemoved + ' 行 ｜ 跨文件疑似重复: ' + rep.crossFileSuspects + ' 组');
    L.push('');
    rep.perFile.forEach(function (p) {
      L.push('▌ ' + p.name);
      if (p.format === 'error') { L.push('   ' + p.error); return; }
      L.push('   识别格式: ' + p.format + ' ｜ 行数: ' + p.rows + '（去重后 ' + p.uniqueRows + '）｜ 资产: ' + p.assets);
      if (p.dateRange) L.push('   日期范围: ' + p.dateRange[0] + ' → ' + p.dateRange[1]);
      L.push('   缺单价: ' + p.missingPrice + ' ｜ 未知类型: ' + p.unknownType + ' ｜ 日期异常: ' + p.badDate + ' ｜ 转出/转入: ' + p.transfers);
      L.push('   列映射: 日期=' + p.columns.date + ' 类型=' + p.columns.type + ' 资产=' + p.columns.asset + ' 数量=' + p.columns.qty + ' 价格=' + p.columns.price + ' 手续费=' + p.columns.fee);
    });
    L.push('');
    L.push('问题清单:');
    if (!rep.issues.length) L.push('   （无）');
    rep.issues.forEach(function (it) { L.push('   [' + it.level + '] ' + it.file + (it.row ? ' 第' + it.row + '行' : '') + ' — ' + it.msg); });
    L.push('');
    L.push('边界: 只做数据体检与格式标准化，不提供税务建议、不代报税；转入/转出、DeFi、NFT、跨链桥成本基础需链上记录。');
    return L.join('\n') + '\n';
  }

  return {
    VERSION: '1.0.0', MAX_ROWS: MAX_ROWS,
    parseCSV: parseCSV, mapColumns: mapColumns, detectFormat: detectFormat,
    normDate: normDate, normType: normType, fnum: fnum,
    preflightFiles: preflightFiles, toNormalizedCSV: toNormalizedCSV, preflightText: preflightText
  };
});
