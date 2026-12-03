let AS_ = "A";
// Run this $ helper and return or update the value used by the analyzer.

const $ = (s) =>
  document.querySelector(
    // Select the matching value for this normal or fallback state.
    s === "#q" || s === "#ans" || s === "#go" ? s + AS_ : s,
  );
// Calculate and return the average of the supplied values.

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length,
  // Calculate and return the spread of the supplied values.
  sd = (a) => {
    const m = mean(a);
    return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
  };
// Run this srt helper and return or update the value used by the analyzer.

const srt = (a) => [...a].sort((x, y) => x - y),
  // Calculate and return a requested percentile from the supplied values.
  pct = (a, p) => srt(a)[Math.min(a.length - 1, Math.floor(a.length * p))],
  // Find and return the middle value from the supplied samples.
  med = (a) => pct(a, 0.5);
// Run this num helper and return or update the value used by the analyzer.

const num = (x) => {
  const n = parseFloat(x);
  // Select the matching value for this normal or fallback state.
  return isFinite(n) ? n : NaN;
};
// Calculate and return the correlation between two value series.

const pear = (a, b) => {
  const ma = mean(a),
    mb = mean(b);
  let n = 0,
    x2 = 0,
    y2 = 0;

  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma,
      y = b[i] - mb;
    n += x * y;
    x2 += x * x;
    y2 += y * y;
  }
  return n / Math.sqrt(x2 * y2 || 1);
};
// Measure and return how strongly two value series change together.

const slope = (a, b) => {
  const ma = mean(a),
    mb = mean(b);
  let n = 0,
    x2 = 0;

  for (let i = 0; i < a.length; i++) {
    n += (a[i] - ma) * (b[i] - mb);
    x2 += (a[i] - ma) ** 2;
  }
  return n / (x2 || 1);
};
// Run this fmt helper and return or update the value used by the analyzer.
// Select the matching value for this normal or fallback state.

const fmt = (n) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1)),
  // Run this arrMin helper and return or update the value used by the analyzer.
  arrMin = (a) => {
    let m = Infinity;

    for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i];
    return m;
  },
  // Run this arrMax helper and return or update the value used by the analyzer.
  arrMax = (a) => {
    let m = -Infinity;

    for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
    return m;
  };
let D = null,
  redraws = [];

/* ---------- parsing ---------- */
// Parse the supplied log data and return normalized flight channels.

function parseText(txt, name) {
  const L = txt.split(/\r?\n/);
  return L.slice(0, 300).some((l) => l.startsWith("FMT,"))
    ? parseAP(L, name)
    : parseCSV(L, name);
}
// Parse the supplied log data and return normalized flight channels.

function parseAP(L, name) {
  const fm = {},
    S = {};

  for (const l of L) {
    // Apply this branch only when the analyzer state matches this case.

    if (!l) continue;
    const p = l.split(",").map((s) => s.trim());
    // Apply this branch only when the analyzer state matches this case.

    if (p[0] === "FMT") {
      fm[p[3]] = p.slice(5);
      continue;
    }
    const c = fm[p[0]];
    // Stop this branch when the required data or view is unavailable.

    if (!c) continue;
    const ti = c.findIndex((x) => x === "TimeUS" || x === "TimeMS");
    // Apply this branch only when the analyzer state matches this case.

    if (ti < 0) continue;
    // Select the matching value for this normal or fallback state.
    const t = num(p[ti + 1]) / (c[ti] === "TimeUS" ? 1e6 : 1e3);
    // Run this callback for each matching item and update the current result or UI.
    c.forEach((n, i) => {
      // Apply this branch only when the analyzer state matches this case.

      if (i === ti) return;
      const v = num(p[i + 1]);
      // Skip missing or invalid values so they do not distort the analysis.

      if (isNaN(v)) return;
      const k = p[0] + "." + n;
      // Select the matching value for this normal or fallback state.
      S[k] ??= { t: [], v: [] };
      S[k].t.push(t);
      S[k].v.push(v);
    });
  }
  return fin({ name, fw: "ArduPilot", S });
}
// Parse the supplied log data and return normalized flight channels.

function parseCSV(L, name) {
  let h = -1;

  for (let i = 0; i < L.length - 1; i++) {
    const c = L[i].split(",");
    // Apply this branch only when the analyzer state matches this case.

    if (
      c.length > 5 &&
      isNaN(num(c[0])) &&
      !isNaN(num(L[i + 1].split(",")[0]))
    ) {
      h = i;
      break;
    }
  }
  // Apply this branch only when the analyzer state matches this case.

  if (h < 0)
    throw new Error(
      "I couldn’t find a table of numbers in this file. Export your log as CSV first.",
    );
  const cols = L[h].split(",").map((s) => s.trim()),
    R = L.slice(h + 1)
      .filter(Boolean)
      .map((l) => l.split(","));
  let ti = cols.findIndex((c) => /^(time|timestamp)/i.test(c));
  // Apply this branch only when the analyzer state matches this case.

  if (ti < 0) ti = 0;
  const timedRows = R.map((row) => ({ row, time: num(row[ti]) })).filter(
      (entry) => isFinite(entry.time),
    ),
    raw = timedRows.map((entry) => entry.time);
  if (!raw.length) throw new Error("No valid timestamps were found in this CSV.");
  const span = Math.max(...raw.slice(0, 50000)) - raw[0],
    timeUnit = cols[ti].match(/[\[(]\s*(us|µs|μs|ms|s)\s*[\])]\s*$/i),
    timeScales = { us: 1e6, "µs": 1e6, "μs": 1e6, ms: 1e3, s: 1 },
    // Select the matching value for this normal or fallback state.
    sc = timeUnit
      ? timeScales[timeUnit[1].toLowerCase()]
      : span > 1e6
        ? 1e6
        : span > 2000
          ? 1e3
          : 1,
    t = raw.map((x) => x / sc);
  const S = {};
  // Run this callback for each matching item and update the current result or UI.
  cols.forEach((c, i) => {
    // Stop this branch when the required data or view is unavailable.

    if (i === ti || !c) return;
    const seriesT = [],
      seriesV = [];
    // Keep missing samples out of the series instead of treating them as real zeroes.
    timedRows.forEach((entry, rowIndex) => {
      const value = num(entry.row[i]);
      if (!isNaN(value)) {
        seriesT.push(t[rowIndex]);
        seriesV.push(value);
      }
    });
    if (seriesV.length) S[c] = { t: seriesT, v: seriesV };
  });
  const all = cols.join(" ");
  const fw = /timestamp|vehicle_|sensor_/i.test(all)
    ? "PX4"
    : /navState|navPos|nav\[/i.test(all)
      ? "INAV"
      : /loopIteration|gyroADC/i.test(all)
        ? "Betaflight"
        : "Unknown (generic CSV)";
  return fin({ name, fw, S });
}
// Run this fin helper and return or update the value used by the analyzer.

function fin(d, options = {}) {
  const worker = options.worker === true,
    preNormalized = !worker && d.workerNormalized === true;
  if (preNormalized) delete d.workerNormalized;
  d.unitReport = [];
  // Apply this branch only when the analyzer state matches this case.

  if (!worker && /Betaflight|INAV/.test(d.fw))
    bfAlias(d.S, d.meta, d.unitReport, d.fw);
  if (!worker) {
    const b = d.S["BARO.Alt"];
    // Continue only while enough samples or items are available.

    if (b && b.v.length) {
      const h = b.v
          .slice(0, Math.max(5, (b.v.length / 50) | 0))
          .sort((x, y) => x - y),
        m = h[h.length >> 1];
      d.S["BARO.Alt"] = { t: b.t, v: b.v.map((x) => x - m) };
    }
  }
  const ks = Object.keys(d.S);
  // Stop or fall back when the required data is empty.

  if (!ks.length) throw new Error("No data channels found in this file.");
  if (!preNormalized) {
    let t0 = Infinity,
      t1 = -Infinity;

    for (const k of ks) {
      const t = d.S[k].t;
      // Apply this branch only when the analyzer state matches this case.

      if (t[0] < t0) t0 = t[0];
      // Apply this branch only when the analyzer state matches this case.

      if (t.at(-1) > t1) t1 = t.at(-1);
    }

    for (const k of ks) d.S[k].t = d.S[k].t.map((x) => x - t0);
    // Run this callback for each matching item and update the current result or UI.
    (d.msgs || []).forEach((m) => (m.t -= t0));
    d.dur = t1 - t0;
  }
  if (worker) d.workerNormalized = true;
  else d.modeSegs = modesOf(d);
  return d;
}

/* ---------- binary parsers ---------- */
const WL_AP = new Set([
  "MAG",
  "BAT",
  "VIBE",
  "RCOU",
  "GPS",
  "CTUN",
  "IMU",
  "POWR",
]);

/* ---------- binary parsers ---------- */
// Parse the supplied log data and return normalized flight channels.

async function parseAny(f) {
  const u = new Uint8Array(await f.arrayBuffer());
  let d;
  // Apply this branch only when the analyzer state matches this case.

  if (u[0] === 0x55 && u[1] === 0x4c && u[2] === 0x6f && u[3] === 0x67)
    d = parseULog(u, f.name);
  // Handle this alternate state after the earlier condition did not match.
  else if (u[0] === 0xa3 && u[1] === 0x95) d = parseBin(u, f.name);
  // Use the fallback behavior when none of the earlier cases match.
  else {
    const hd = new TextDecoder("latin1")
      .decode(u.subarray(0, 400))
      .split("\n")[0];
    // Apply this branch only when the analyzer state matches this case.

    if (/^H /.test(hd) && !hd.includes(",")) d = parseBB(u, f.name);
    // Apply this branch only when the analyzer state matches this case.
    else d = parseText(new TextDecoder().decode(u), f.name);
  }
  // Validate or handle the selected file or attachment before continuing.

  if (f && f.lastModified) d.fileModified = f.lastModified;
  return d;
}
// Parse the supplied log data and return normalized flight channels.

function parseBin(u, name) {
  const dv = new DataView(u.buffer, u.byteOffset, u.length),
    td = new TextDecoder(),
    S = {},
    msgs = [],
    n = u.length,
    fm = {
      128: {
        len: 89,
        name: "FMT",
        fmt: "BBnNZ",
        cols: ["Type", "Length", "Name", "Format", "Columns"],
      },
    };
  const sz = {
      b: 1,
      B: 1,
      M: 1,
      h: 2,
      H: 2,
      c: 2,
      C: 2,
      i: 4,
      I: 4,
      e: 4,
      E: 4,
      L: 4,
      f: 4,
      n: 4,
      N: 16,
      Z: 64,
      d: 8,
      q: 8,
      Q: 8,
      a: 64,
    },
    sub = {
      2: "Radio",
      3: "Compass",
      5: "Radio failsafe",
      6: "Battery failsafe",
      7: "GPS failsafe",
      8: "Ground station failsafe",
      9: "Fence failsafe",
      11: "GPS",
      12: "Crash check",
      16: "EKF check",
      17: "EKF failsafe",
      18: "Barometer",
      19: "CPU",
    };
  let p = 0;

  while (p + 3 <= n) {
    // Apply this branch only when the analyzer state matches this case.

    if (u[p] !== 0xa3 || u[p + 1] !== 0x95) {
      p++;
      continue;
    }
    const f = fm[u[p + 2]];
    // Apply this branch only when the analyzer state matches this case.

    if (!f || p + f.len > n) {
      p++;
      continue;
    }
    let o = p + 3;
    const row = [];

    for (const c of f.fmt) {
      let v = 0;
      // Run this switch helper and return or update the value used by the analyzer.
      // Choose the matching flight-log or UI case for the current value.
      // Choose the matching case for the current flight-log or UI state.

      switch (c) {
        case "b":
          v = dv.getInt8(o);
          break;
        case "B":
        case "M":
          v = u[o];
          break;
        case "h":
          v = dv.getInt16(o, true);
          break;
        case "H":
          v = dv.getUint16(o, true);
          break;
        case "c":
          v = dv.getInt16(o, true) / 100;
          break;
        case "C":
          v = dv.getUint16(o, true) / 100;
          break;
        case "i":
          v = dv.getInt32(o, true);
          break;
        case "I":
          v = dv.getUint32(o, true);
          break;
        case "e":
          v = dv.getInt32(o, true) / 100;
          break;
        case "E":
          v = dv.getUint32(o, true) / 100;
          break;
        case "L":
          v = dv.getInt32(o, true) * 1e-7;
          break;
        case "f":
          v = dv.getFloat32(o, true);
          break;
        case "d":
          v = dv.getFloat64(o, true);
          break;
        case "q":
          v = Number(dv.getBigInt64(o, true));
          break;
        case "Q":
          v = Number(dv.getBigUint64(o, true));
          break;
        case "n":
        case "N":
        case "Z":
          v = td.decode(u.subarray(o, o + sz[c])).replace(/\0[\s\S]*$/, "");
      }
      row.push(v);
      o += sz[c] || 0;
    }
    const id = u[p + 2];
    p += f.len;
    // Apply this branch only when the analyzer state matches this case.

    if (id === 128) {
      fm[row[0]] = {
        len: row[1],
        name: row[2],
        fmt: row[3],
        cols: row[4].split(","),
      };
      continue;
    }
    const c = f.cols,
      ti = c.indexOf("TimeUS"),
      // Select the matching value for this normal or fallback state.
      t = ti >= 0 ? row[ti] / 1e6 : NaN;
    // Apply this branch only when the analyzer state matches this case.

    if (f.name === "MSG") {
      msgs.push({ t, s: row[c.indexOf("Message")] });
      continue;
    }
    // Apply this branch only when the analyzer state matches this case.

    if (f.name === "ERR") {
      const s = row[c.indexOf("Subsys")],
        e = row[c.indexOf("ECode")];
      msgs.push({
        t,
        s:
          "Error: " +
          (sub[s] || "subsystem " + s) +
          // Select the matching value for this normal or fallback state.
          (e ? " triggered (code " + e + ")" : " cleared"),
      });
      continue;
    }
    // Skip missing or invalid values so they do not distort the analysis.

    if (isNaN(t)) continue;
    let ii = c.indexOf("I");
    // Apply this branch only when the analyzer state matches this case.

    if (ii < 0) ii = c.indexOf("Instance");
    // Select the matching value for this normal or fallback state.
    const nn = f.name + (ii >= 0 && row[ii] > 0 ? "#" + row[ii] : "");
    // Run this callback for each matching item and update the current result or UI.
    c.forEach((k, i) => {
      // Skip missing or invalid values so they do not distort the analysis.

      if (i === ti || i === ii || typeof row[i] !== "number" || isNaN(row[i]))
        return;
      const key = nn + "." + k;
      // Select the matching value for this normal or fallback state.
      S[key] ??= { t: [], v: [] };
      S[key].t.push(t);
      S[key].v.push(row[i]);
    });
  }
  return fin({ name, fw: "ArduPilot (binary .bin)", S, msgs });
}
// Parse the supplied log data and return normalized flight channels.

function parseULog(u, name) {
  const dv = new DataView(u.buffer, u.byteOffset, u.length),
    td = new TextDecoder(),
    F = {},
    sb = {},
    S = {},
    msgs = [];
  let p = 16;
  const T = {
    int8_t: [1, "getInt8"],
    uint8_t: [1, "getUint8"],
    bool: [1, "getUint8"],
    char: [1, "getUint8"],
    int16_t: [2, "getInt16"],
    uint16_t: [2, "getUint16"],
    int32_t: [4, "getInt32"],
    uint32_t: [4, "getUint32"],
    int64_t: [8, "getBigInt64"],
    uint64_t: [8, "getBigUint64"],
    float: [4, "getFloat32"],
    double: [8, "getFloat64"],
  };
  // Run this lay helper and return or update the value used by the analyzer.
  const lay = (nm) => {
    const F0 = F[nm];
    // Apply this branch only when the analyzer state matches this case.

    if (F0.fl) return F0.fl;
    let off = 0;
    const items = [];

    for (const fl of F0.fields) {
      // Select the matching value for this normal or fallback state.
      const m = fl.match(/^(\w+)(?:\[(\d+)\])?\s+(\w+)$/);
      // Apply this branch only when the analyzer state matches this case.

      if (!m) continue;
      const [, ty, cn, fn] = m,
        // Select the matching value for this normal or fallback state.
        c = cn ? +cn : 1;
      // Apply this branch only when the analyzer state matches this case.

      if (T[ty]) {
        const [s, g] = T[ty];
        // Apply this branch only when the analyzer state matches this case.

        if (!fn.startsWith("_padding") && ty !== "char")
          for (let i = 0; i < c; i++)
            items.push({
              // Select the matching value for this normal or fallback state.
              k: cn ? fn + "[" + i + "]" : fn,
              off: off + i * s,
              sz: s,
              g,
            });
        off += s * c;
        // Try this next state after the earlier condition does not match.
      } else if (F[ty]) {
        const l = lay(ty);

        for (let i = 0; i < c; i++)
          for (const e of l.items)
            items.push({
              // Select the matching value for this normal or fallback state.
              k: fn + (cn ? "[" + i + "]" : "") + "." + e.k,
              off: off + i * l.size + e.off,
              sz: e.sz,
              g: e.g,
            });
        off += l.size * c;
      }
    }
    return (F0.fl = { items, size: off });
  };

  while (p + 3 <= u.length) {
    const s = dv.getUint16(p, true),
      ty = String.fromCharCode(u[p + 2]),
      q = p + 3;
    p = q + s;
    // Continue only while enough samples or items are available.

    if (p > u.length) break;
    // Apply this branch only when the analyzer state matches this case.

    if (ty === "F") {
      const x = td.decode(u.subarray(q, q + s)),
        i = x.indexOf(":");
      F[x.slice(0, i)] = {
        fields: x
          .slice(i + 1)
          .split(";")
          .filter(Boolean),
      };
      // Try this next state after the earlier condition does not match.
    } else if (ty === "A") {
      const w = td.decode(u.subarray(q + 3, q + s));
      // Select the matching enabled or disabled UI value.
      sb[dv.getUint16(q + 1, true)] = { w, nm: w + (u[q] ? "_" + u[q] : "") };
      // Try this next state after the earlier condition does not match.
    } else if (ty === "L") {
      msgs.push({
        t: Number(dv.getBigUint64(q + 1, true)) / 1e6,
        s: td.decode(u.subarray(q + 9, q + s)),
      });
      // Try this next state after the earlier condition does not match.
    } else if (ty === "D") {
      const a = sb[dv.getUint16(q, true)];
      // Stop this branch when the required data or view is unavailable.

      if (!a || !F[a.w]) continue;
      const l = lay(a.w),
        o = q + 2,
        tm = l.items.find((e) => e.k === "timestamp");
      // Apply this branch only when the analyzer state matches this case.

      if (!tm) continue;
      const t = Number(dv.getBigUint64(o + tm.off, true)) / 1e6;

      for (const e of l.items) {
        // Apply this branch only when the analyzer state matches this case.

        if (e === tm) continue;
        let v = dv[e.g](o + e.off, true);
        // Apply this branch only when the analyzer state matches this case.

        if (typeof v === "bigint") v = Number(v);
        // Skip missing or invalid values so they do not distort the analysis.

        if (!isFinite(v)) continue;
        const k = a.nm + "." + e.k;
        // Select the matching value for this normal or fallback state.
        S[k] ??= { t: [], v: [] };
        S[k].t.push(t);
        S[k].v.push(v);
      }
    }
  }
  pxAlias(S);
  return fin({ name, fw: "PX4 (binary .ulg)", S, msgs });
}
// Parse the supplied log data and return normalized flight channels.

function parseBB(u, name) {
  const td = new TextDecoder("latin1");
  // Find all flight log starts ("H Product:" or start of file) to support multi-log .BBL/.BFL files
  const starts = [];

  for (let i = 0; i < u.length - 10; i++) {
    // Apply this branch only when the analyzer state matches this case.

    if (
      u[i] === 72 &&
      u[i + 1] === 32 &&
      u[i + 2] === 80 &&
      u[i + 3] === 114 &&
      u[i + 4] === 111 &&
      u[i + 5] === 100 &&
      u[i + 6] === 117 &&
      u[i + 7] === 99 &&
      u[i + 8] === 116 &&
      u[i + 9] === 58
    )
      starts.push(i);
  }
  // Stop or fall back when the required data is empty.

  if (!starts.length) starts.push(0);

  // Run this decodeOne helper and return or update the value used by the analyzer.

  function decodeOne(startPos, endPos) {
    const H = {};
    let p = startPos;

    while (p + 1 < endPos && u[p] === 72 && u[p + 1] === 32) {
      let e = p;

      while (e < endPos && u[e] !== 10) e++;
      const l = td.decode(u.subarray(p, e)).replace(/\r$/, ""),
        i = l.indexOf(":");
      // Apply this branch only when the analyzer state matches this case.

      if (i > 0) H[l.slice(2, i)] = l.slice(i + 1);
      p = e + 1;
    }
    // Run this L helper and return or update the value used by the analyzer.
    const L = (k) =>
        (H[k] || "")
          .split(",")
          .filter((x) => x !== "")
          .map(Number),
      nm = (H["Field I name"] || "").split(",");
    // Skip missing or invalid values so they do not distort the analysis.

    if (nm.length < 3) return null;
    const D0 = {};

    for (const f of "IPSGH")
      D0[f] = {
        pr: L("Field " + f + " predictor"),
        en: L("Field " + f + " encoding"),
        n: (H["Field " + f + " name"] || "").split(","),
      };
    D0.P.en = D0.P.en.slice(0, nm.length);
    const mt = +H.minthrottle || 0,
      vr = +H.vbatref || 0,
      m0 = nm.indexOf("motor[0]"),
      ti = nm.indexOf("time");
    // Skip missing or invalid values so they do not distort the analysis.

    if (ti < 0) return null;
    // Run this b helper and return or update the value used by the analyzer.
    // Select the matching value for this normal or fallback state.
    const b = () => (p < endPos ? u[p++] : 0),
      // Run this uv helper and return or update the value used by the analyzer.
      uv = () => {
        let v = 0,
          s = 0,
          c;
        do {
          c = b();
          v += (c & 127) * 2 ** s;
          s += 7;
        } while (c & 128 && p < endPos && s < 42);
        return v;
      },
      // Run this sv helper and return or update the value used by the analyzer.
      sv = () => {
        const v = uv();
        // Select the matching value for this normal or fallback state.
        return v % 2 ? -(v + 1) / 2 : v / 2;
      },
      // Run this s8 helper and return or update the value used by the analyzer.
      // Select the matching value for this normal or fallback state.
      s8 = (x) => (x > 127 ? x - 256 : x),
      // Run this s16 helper and return or update the value used by the analyzer.
      // Select the matching value for this normal or fallback state.
      s16 = (x) => (x > 32767 ? x - 65536 : x),
      // Run this sb helper and return or update the value used by the analyzer.
      // Select the matching value for this normal or fallback state.
      sb = (x, n) => (x >= 2 ** (n - 1) ? x - 2 ** n : x);
    let lastT = 0,
      buf = 0,
      nib = 0,
      home = [0, 0];

    // Run this rd helper and return or update the value used by the analyzer.

    function rd(d, pv, p2) {
      const n = d.en.length,
        r = new Array(n).fill(0),
        c = new Array(n).fill(0);

      for (let i = 0; i < n;) {
        const e = d.en[i];
        // Apply this branch only when the analyzer state matches this case.

        if (e === 0) r[i++] = sv();
        // Handle this alternate state after the earlier condition did not match.
        else if (e === 1) r[i++] = uv();
        // Handle this alternate state after the earlier condition did not match.
        else if (e === 3) r[i++] = -sb(uv() & 0x3fff, 14);
        // Handle this alternate state after the earlier condition did not match.
        else if (e === 9) i++;
        // Handle this alternate state after the earlier condition did not match.
        else if (e === 6) {
          let k = 1;

          while (k < 8 && d.en[i + k] === 6) k++;
          // Apply this branch only when the analyzer state matches this case.

          if (k === 1) r[i] = sv();
          // Use the fallback behavior when none of the earlier cases match.
          else {
            const h = b();
            // Select the matching value for this normal or fallback state.

            for (let j = 0; j < k; j++) r[i + j] = (h >> j) & 1 ? sv() : 0;
          }
          i += k;
          // Try this next state after the earlier condition does not match.
        } else if (e === 7) {
          const l = b(),
            s = l >> 6;
          let v;
          // Apply this branch only when the analyzer state matches this case.

          if (s === 0)
            v = [sb((l >> 4) & 3, 2), sb((l >> 2) & 3, 2), sb(l & 3, 2)];
          // Handle this alternate state after the earlier condition did not match.
          else if (s === 1) {
            const x = b();
            v = [sb(l & 15, 4), sb(x >> 4, 4), sb(x & 15, 4)];
            // Try this next state after the earlier condition does not match.
          } else if (s === 2) {
            const x = b(),
              y = b();
            v = [sb(l & 63, 6), sb(x & 63, 6), sb(y & 63, 6)];
            // Use the fallback behavior when none of the earlier cases match.
          } else {
            v = [];

            for (let j = 0; j < 3; j++) {
              const t = (l >> (2 * j)) & 3,
                // Select the matching value for this normal or fallback state.
                a = t ? b() : 0;
              v.push(
                t === 0
                  ? s8(b())
                  : t === 1
                    ? s16(a | (b() << 8))
                    : t === 2
                      ? sb(a | (b() << 8) | (b() << 16), 24)
                      : a | (b() << 8) | (b() << 16) | (b() << 24) | 0,
              );
            }
          }

          for (let j = 0; j < 3 && i + j < n; j++) r[i + j] = v[j];
          i += 3;
          // Try this next state after the earlier condition does not match.
        } else if (e === 8) {
          let sl = b();
          nib = 0;
          const v = [];

          for (let j = 0; j < 4; j++) {
            const t = sl & 3;
            sl >>= 2;
            // Apply this branch only when the analyzer state matches this case.

            if (t === 0) v.push(0);
            // Handle this alternate state after the earlier condition did not match.
            else if (t === 1) {
              // Apply this branch only when the analyzer state matches this case.

              if (!nib) {
                buf = b();
                v.push(sb(buf >> 4, 4));
                nib = 1;
                // Use the fallback behavior when none of the earlier cases match.
              } else {
                v.push(sb(buf & 15, 4));
                nib = 0;
              }
              // Try this next state after the earlier condition does not match.
            } else if (t === 2) {
              // Apply this branch only when the analyzer state matches this case.

              if (!nib) v.push(s8(b()));
              // Use the fallback behavior when none of the earlier cases match.
              else {
                let x = (buf << 4) & 255;
                buf = b();
                x |= buf >> 4;
                v.push(s8(x));
              }
              // Use the fallback behavior when none of the earlier cases match.
            } else {
              // Apply this branch only when the analyzer state matches this case.

              if (!nib) {
                const x = b(),
                  y = b();
                v.push(s16((x << 8) | y));
                // Use the fallback behavior when none of the earlier cases match.
              } else {
                let x = (buf << 4) & 255;
                buf = b();
                x |= buf >> 4;
                let y = (buf << 4) & 255;
                buf = b();
                y |= buf >> 4;
                v.push(s16((x << 8) | y));
              }
            }
          }

          for (let j = 0; j < 4 && i + j < n; j++) r[i + j] = v[j];
          i += 4;
          // Try this next state after the earlier condition does not match.
        } else if (e === 10) {
          const l = b(),
            s = l >> 6;
          let v;
          // Apply this branch only when the analyzer state matches this case.

          if (s === 0)
            v = [sb((l >> 4) & 3, 2), sb((l >> 2) & 3, 2), sb(l & 3, 2)];
          // Handle this alternate state after the earlier condition did not match.
          else if (s === 1) {
            const x = b();
            v = [sb(l & 15, 4), sb(x >> 4, 4), sb(x & 15, 4)];
            // Try this next state after the earlier condition does not match.
          } else if (s === 2) {
            const x = b(),
              y = b();
            v = [sb(l & 63, 6), sb(x & 63, 6), sb(y & 63, 6)];
            // Use the fallback behavior when none of the earlier cases match.
          } else {
            v = [];

            for (let j = 0; j < 3; j++) {
              const t = (l >> (2 * j)) & 3;
              v.push(
                t === 0
                  ? 0
                  : t === 1
                    ? s8(b())
                    : t === 2
                      ? s16(b() | (b() << 8))
                      : b() | (b() << 8) | (b() << 16) | (b() << 24) | 0,
              );
            }
          }

          for (let j = 0; j < 3 && i + j < n; j++) r[i + j] = v[j];
          i += 3;
        } else return null;
      }

      for (let i = 0; i < n; i++) {
        let x = r[i];
        // Run this switch helper and return or update the value used by the analyzer.
        // Choose the matching flight-log or UI case for the current value.
        // Choose the matching case for the current flight-log or UI state.

        switch (d.pr[i]) {
          case 1:
            x += pv[i];
            break;
          case 2:
            x += 2 * pv[i] - p2[i];
            break;
          case 3:
            x += Math.trunc((pv[i] + p2[i]) / 2);
            break;
          case 4:
            x += mt;
            break;
          case 5:
            x += c[m0];
            break;
          case 6:
            x = pv[i] + 1;
            break;
          case 7:
            // Select the matching value for this normal or fallback state.
            x += home[/\[1\]/.test((d.n || [])[i] || "") ? 1 : 0];
            break;
          case 8:
            x += 1500;
            break;
          case 9:
            x += vr;
            break;
          case 10:
            x += lastT;
            break;
        }
        c[i] = x;
      }
      return c;
    }

    const Z = new Array(Math.max(64, nm.length)).fill(0),
      cols = nm.map(() => []),
      gn = D0.G.n,
      gi = gn.indexOf("time"),
      GR_ = [],
      sn = D0.S.n,
      SR_ = [];
    let pv = null,
      p2 = null,
      lg = Z,
      tl = -1,
      bad = 0,
      synced = false;
    // Run this keep helper and return or update the value used by the analyzer.
    const keep = (c) => {
      const t = c[ti];
      // Apply this branch only when the analyzer state matches this case.

      if (tl >= 0 && (t < tl || t - tl > 5e6)) {
        bad++;
        return false;
      }
      tl = t;
      // Run this callback for each matching item and update the current result or UI.
      c.forEach((x, i) => cols[i].push(x));
      return true;
    };
    try {
      while (p < endPos) {
        const f = String.fromCharCode(b());
        // Apply this branch only when the analyzer state matches this case.

        if (f === "I") {
          const c = rd(D0.I, Z, Z);
          // Stop this branch when the required data or view is unavailable.

          if (!c) {
            synced = false;
            continue;
          }
          pv = p2 = c;
          lastT = c[ti];
          tl = -1;
          synced = true;
          keep(c);
          // Try this next state after the earlier condition does not match.
        } else if (f === "P" && synced && pv) {
          const pSave = p,
            c = rd(D0.P, pv, p2 || pv);
          // Stop this branch when the required data or view is unavailable.

          if (!c || !keep(c)) {
            synced = false;
            p = pSave;
            // Use the fallback behavior when none of the earlier cases match.
          } else {
            p2 = pv;
            pv = c;
            lastT = c[ti];
          }
          // Try this next state after the earlier condition does not match.
        } else if (f === "S" && D0.S.en.length) {
          const sr = rd(D0.S, Z, Z);
          // Apply this branch only when the analyzer state matches this case.

          if (sr && lastT > 0) SR_.push([lastT, sr]);
          // Try this next state after the earlier condition does not match.
        } else if (f === "G" && D0.G.en.length) {
          const gr = rd(D0.G, lg, lg);
          // Apply this branch only when the analyzer state matches this case.

          if (gr) {
            lg = gr;
            GR_.push(lg);
          }
          // Try this next state after the earlier condition does not match.
        } else if (f === "H" && D0.H.en.length) {
          const hm = rd(D0.H, Z, Z);
          // Apply this branch only when the analyzer state matches this case.

          if (hm) home = [hm[0] || 0, hm[1] || 0];
          // Try this next state after the earlier condition does not match.
        } else if (f === "E") {
          const e = b();
          // Apply this branch only when the analyzer state matches this case.

          if (e === 255) {
            p += 11;
            break;
            // Try this next state after the earlier condition does not match.
          } else if (e === 0) {
            uv();
            // Try this next state after the earlier condition does not match.
          } else if (e === 10) {
            const fn = b();
            // Apply this branch only when the analyzer state matches this case.

            if (fn & 128) p += 4;
            // Apply this branch only when the analyzer state matches this case.
            else sv();
            // Try this next state after the earlier condition does not match.
          } else if (e === 11) {
            uv();
            uv();
            synced = false;
            // Try this next state after the earlier condition does not match.
          } else if (e === 12) {
            uv();
            // Try this next state after the earlier condition does not match.
          } else if (e === 13) {
            uv();
            uv();
            // Try this next state after the earlier condition does not match.
          } else if (e === 14 || e === 15) {
            uv();
          }
        }
      }
    } catch (e) {}
    // Skip missing or invalid values so they do not distort the analysis.

    if (cols[0].length < 20) return null;
    return {
      H,
      nm,
      ti,
      cols,
      gn,
      gi,
      GR_,
      sn,
      SR_,
      bad,
      count: cols[0].length,
    };
  }

  let best = null;

  for (let s = 0; s < starts.length; s++) {
    const res = decodeOne(
      starts[s],
      // Choose the empty-data result or fallback for the current view.
      s + 1 < starts.length ? starts[s + 1] : u.length,
    );
    // Apply this branch only when the analyzer state matches this case.

    if (res && (!best || res.count > best.count)) best = res;
  }
  // Apply this branch only when the analyzer state matches this case.

  if (!best)
    throw new Error(
      "I couldn’t decode this blackbox file reliably. In Blackbox Explorer choose Export CSV, then load that file.",
    );
  const { H, nm, ti, cols, gn, gi, GR_, sn, SR_ } = best;
  const t = cols[ti].map((x) => x / 1e6),
    S = {};
  // Run this callback for each matching item and update the current result or UI.
  nm.forEach((k, i) => {
    // Apply this branch only when the analyzer state matches this case.

    if (i === ti || k === "loopIteration") return;
    let v = cols[i];
    // Apply this check because the battery or power sample affects the result.

    if (/^vbat/i.test(k)) {
      const m = Math.abs(med(v.slice(0, 3000))),
        d = [1, 10, 100].find((d) => m / d >= 3.3 && m / d <= 60) || 1;
      v = v.map((x) => x / d);
    } else if (
      /^amperage/i.test(k) &&
      // Select the matching value for this normal or fallback state.
      v.reduce((a, x) => (x > a ? x : a), -1e9) > 500
    )
      v = v.map((x) => x / 100);
    S[k] = { t, v };
  });
  // Continue only while enough samples or items are available.

  if (GR_.length > 5 && gi >= 0) {
    const gt = GR_.map((r) => r[gi] / 1e6);
    // Run this callback for each matching item and update the current result or UI.
    gn.forEach((k, i) => {
      // Apply this branch only when the analyzer state matches this case.

      if (i === gi || !k) return;
      let v = GR_.map((r) => r[i]);
      // Validate the geographic sample before it affects distance or map calculations.

      if (k === "GPS_speed") v = v.map((x) => x / 100);
      // Handle this alternate state after the earlier condition did not match.
      else if (
        k === "GPS_altitude" &&
        !/INAV/i.test(H["Firmware revision"] || "")
      )
        v = v.map((x) => x / 10);
      S[k] = { t: gt, v };
    });
  }
  // Continue only while enough samples or items are available.

  if (SR_.length && sn.length) {
    const st = SR_.map((r) => r[0] / 1e6);
    // Run this callback for each matching item and update the current result or UI.
    sn.forEach((k, i) => {
      // Apply this branch only when the analyzer state matches this case.

      if (!k) return;
      S[k] = { t: st, v: SR_.map((r) => r[1][i]) };
    });
  }
  return fin({
    name,
    fw: /INAV/i.test(
      (H["Firmware revision"] || "") + (H["Firmware type"] || ""),
    )
      ? "INAV (binary blackbox)"
      : "Betaflight (binary blackbox)",
    S,
    meta: {
      isBB: 1,
      fwRev: H["Firmware revision"] || "",
      acc1G: +H.acc_1G || 0,
      gyroScale: parseFloat(H["gyro.scale"]) || 0,
      vbatref: +H.vbatref || 0,
      home: best.home || [0, 0],
      startTime: H["Log start datetime"] || "",
    },
  });
}

/* ---------- helpers ---------- */
// Run this K helper and return or update the value used by the analyzer.

const K = (re) => {
    const keys = Object.keys(D.S),
      matches = (key) => {
        re.lastIndex = 0;
        return re.test(key);
      };
    return (
      keys.find((key) => /^[A-Z][A-Z0-9]*\./.test(key) && matches(key)) ||
      keys.find(matches)
    );
  },
  // Run this G helper and return or update the value used by the analyzer.
  G = (re) => {
    const k = K(re);
    // Select the matching value for this normal or fallback state.
    return k ? D.S[k] : null;
  };
