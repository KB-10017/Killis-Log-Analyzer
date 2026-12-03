// Run this tri helper and return or update the value used by the analyzer.

function tri(res) {
  for (const re of res) {
    const k = Object.keys(D.S)
      .filter((x) => re.test(x))
      .sort();
    // Continue only while enough samples or items are available.

    if (k.length >= 3) return k.slice(0, 3).map((x) => D.S[x]);
  }
  return null;
}
// Run this ds helper and return or update the value used by the analyzer.

const ds = (s, m = 6000) => {
  const k = Math.ceil(s.t.length / m);
  return k <= 1
    ? s
    : {
        t: s.t.filter((_, i) => i % k == 0),
        v: s.v.filter((_, i) => i % k == 0),
      };
};
// Align one channel with another channel and return matched time/value samples.

function align(a, b) {
  const v = [],
    n = b.t.length;
  let j = 0;

  for (const t of a.t) {
    while (j < n - 2 && b.t[j + 1] < t) j++;
    const k = Math.min(j + 1, n - 1),
      f =
        b.t[k] > b.t[j]
          ? Math.min(1, Math.max(0, (t - b.t[j]) / (b.t[k] - b.t[j])))
          : 0;
    v.push(b.v[j] + (b.v[k] - b.v[j]) * f);
  }
  return { t: a.t, v };
}
// Run this mag3 helper and return or update the value used by the analyzer.

function mag3(tr, m) {
  const a = ds(tr[0], m),
    b = align(a, ds(tr[1], m)),
    c = align(a, ds(tr[2], m));
  return { t: a.t, v: a.v.map((x, i) => Math.hypot(x, b.v[i], c.v[i])) };
}
// Run this hp helper and return or update the value used by the analyzer.

function hp(s) {
  const n = s.v.length,
    w = Math.max(2, Math.round((n / (s.t[n - 1] - s.t[0] || 1)) * 0.1)),
    pre = [0];

  for (const v of s.v) pre.push(pre.at(-1) + v);
  return {
    t: s.t,
    v: s.v.map((x, i) => {
      const a = Math.max(0, i - w),
        b = Math.min(n, i + w + 1);
      return x - (pre[b] - pre[a]) / (b - a);
    }),
  };
}
// Run this winrms helper and return or update the value used by the analyzer.

function winrms(s, w = 1) {
  const t = [],
    v = [],
    n = s.t.length;
  let i = 0;

  while (i < n) {
    const t0 = s.t[i];
    let j = i,
      a = 0;

    while (j < n && s.t[j] < t0 + w) {
      a += s.v[j] ** 2;
      j++;
    }
    t.push(t0 + w / 2);
    v.push(Math.sqrt(a / (j - i)));
    i = j;
  }
  return { t, v };
}
// Run this regs helper and return or update the value used by the analyzer.

function regs(t, v, thr) {
  const o = [];
  let s = null;

  for (let i = 0; i < v.length; i++) {
    // Apply this branch only when the analyzer state matches this case.

    if (v[i] > thr) {
      // Skip missing or invalid values so they do not distort the analysis.

      if (s === null) s = t[i];
      // Try this next state after the earlier condition does not match.
    } else if (s !== null) {
      o.push([s, t[i]]);
      s = null;
    }
  }
  // Skip missing or invalid values so they do not distort the analysis.

  if (s !== null) o.push([s, t.at(-1)]);
  return o.slice(0, 60);
}
const CUR = /^BAT\.Curr$|amperage|current_a$|^CURR\.Curr$/i,
  THR =
    /^CTUN\.ThO$|^CTUN\.ThI$|rcCommand\[3\]|^RCOU\.C1$|^motor\[0\]|actuator_outputs.*output\[0\]/i;
// Run this T helper and return or update the value used by the analyzer.

const T = (v, c, title, say, saw, fix, P, Rg, extra) => ({
  v,
  c,
  title,
  say,
  saw,
  fix,
  P: P || [],
  Rg: Rg || [],
  ...extra,
});
// Run this NA helper and return or update the value used by the analyzer.

const NA = (title, why) =>
  T("na", 0, title, "I can’t check this: " + why, [], []);

/* ---------- checks ---------- */
const checks = {
  // Run this mag helper and return or update the value used by the analyzer.
  mag() {
    const ti = "Compass interference",
      tr = tri([/^MAG\.Mag[XYZ]$/, /magnetometer_ga\[\d\]/, /^magADC\[\d\]/]);
    // Use this fallback when the required flight-log channel is missing.

    if (!tr)
      return NA(
        ti,
        "this log has no compass data. Betaflight doesn’t record it; try an INAV, ArduPilot or PX4 log.",
      );
    const m = mag3(tr, 6000),
      lg = G(CUR) || G(THR),
      // Select the matching value for this normal or fallback state.
      ln = G(CUR) ? "Current (A)" : "Throttle",
      // Select the matching value for this normal or fallback state.
      L = lg ? align(m, ds(lg, 6000)) : null,
      mu = mean(m.v),
      cv = sd(m.v) / mu;
    let r = 0,
      chg = 0;
    // Apply this branch only when the analyzer state matches this case.

    if (L) {
      r = pear(L.v, m.v);
      chg = ((slope(L.v, m.v) * (pct(L.v, 0.95) - pct(L.v, 0.05))) / mu) * 100;
    }
    const link = L && r > 0.6 && cv > 0.04,
      saw = [
        `Compass strength varied by ${(cv * 100).toFixed(1)}% around its average (a healthy compass stays almost flat).`,
      ];
    // Apply this branch only when the analyzer state matches this case.

    if (L)
      saw.push(
        `Link between ${ln.toLowerCase()} and compass strength: r = ${r.toFixed(2)} (1 = move together, 0 = unrelated).`,
        `From low to high load the field changed about ${chg.toFixed(0)}%.`,
      );
    let v, c, say;
    // Apply this branch only when the analyzer state matches this case.

    if (link) {
      v = "bad";
      c = Math.min(95, Math.round(62 + Math.abs(r) * 33));
      say = `Yes, compass interference very likely happened. The compass reading rises and falls with your ${ln.toLowerCase()}, which means the wires or motors are disturbing it.`;
      // Try this next state after the earlier condition does not match.
    } else if (L && r > 0.35 && cv > 0.025) {
      v = "warn";
      c = 70;
      say =
        "Possibly. The compass is partly following your load, but the link is weak.";
      // Try this next state after the earlier condition does not match.
    } else if (cv > 0.2) {
      v = "warn";
      c = 65;
      say =
        "The compass reading is unstable, but it doesn’t follow your throttle or current. Suspect nearby metal, a bad calibration, or a loose mount.";
      // Use the fallback behavior when none of the earlier cases match.
    } else {
      v = "ok";
      c = 85;
      say =
        "No. The compass strength stayed steady and did not follow your load.";
    }
    return T(
      v,
      c,
      ti,
      say,
      saw,
      v === "ok"
        ? []
        : [
            "Move the compass/GPS on a mast at least 10 to 15 cm above the power wires and ESCs.",
            "Twist the battery + and − wires together and route them away from the compass.",
            "Redo compass calibration outdoors, away from metal and phones.",
            "ArduPilot: run Compass Motor Calibration (COMPASSMOT). PX4: prefer the external compass and disable the internal one.",
            "Check that no magnet, steel screw or speaker sits near the compass.",
          ],
      [
        { name: "Compass strength", ...m, color: "--c1" },
        // Select the matching value for this normal or fallback state.
        ...(L ? [{ name: ln, ...L, color: "--c2" }] : []),
      ],
      regs(m.t, m.v, mu + 1.5 * sd(m.v)),
      { link },
    );
  },
  // Run this vib helper and return or update the value used by the analyzer.
  vib() {
    const ti = "Vibration",
      vb = tri([/^VIBE\.Vibe[XYZ]$/]);
    // Apply this branch only when the analyzer state matches this case.

    if (vb) {
      const a = ds(vb[0], 6000),
        b = align(a, ds(vb[1], 6000)),
        c = align(a, ds(vb[2], 6000)),
        v = a.v.map((x, i) => Math.max(x, b.v[i], c.v[i])),
        p95 = pct(v, 0.95),
        mx = arrMax(v);
      const bad = p95 > 30,
        warn = p95 > 15;
      return T(
        // Select the matching value for this normal or fallback state.
        bad ? "bad" : warn ? "warn" : "ok",
        90,
        ti,
        bad
          ? "Yes, vibration is too high. The flight controller is seeing shaking that can confuse its position and attitude estimate."
          : warn
            ? "Some vibration. It is borderline and worth fixing before it causes drift."
            : "No. Vibration stayed low.",
        [
          `Typical worst-axis vibration: ${p95.toFixed(0)} m/s² (good is under 15, trouble above 30).`,
          `Peak: ${mx.toFixed(0)} m/s².`,
        ],
        bad || warn
          ? [
              "Check props for chips or bends; replace any doubtful prop.",
              "Check motor bells and bearings by spinning them by hand.",
              "Soft-mount the flight controller (rubber grommets) and keep wires from pulling on it.",
              "Tighten all screws; make sure the frame arms are not cracked.",
            ]
          : [],
        [{ name: "Vibration (m/s²)", t: a.t, v, color: "--c1" }],
        regs(a.t, v, 30),
      );
    }
    const tr = tri([
      /^IMU\.Acc[XYZ]$/,
      /^accADC\[\d\]/,
      /^accSmooth\[\d\]/,
      /accelerometer_m_s2\[\d\]/,
      /sensor_accel.*\.[xyz]$/,
    ]);
    // Use this fallback when the required flight-log channel is missing.

    if (!tr) return NA(ti, "no accelerometer or vibration data found.");
    if (/Betaflight|INAV/i.test(D.fw)) {
      const rawAcc = ["accSmooth", "accADC"]
        .map((prefix) => [0, 1, 2].map((i) => D.S[`${prefix}[${i}]`]))
        .find((axes) => axes.every(Boolean));
      if (rawAcc) {
        let invalid = 0;
        const n = Math.min(...rawAcc.map((axis) => axis.v.length));
        for (let i = 0; i < n; i++)
          if (rawAcc.some((axis) => axis.v[i] < -32768 || axis.v[i] > 32767))
            invalid++;
        if (invalid)
          return T(
            "warn",
            65,
            ti,
            "The accelerometer data contains out-of-range samples, so vibration cannot be assessed reliably.",
            [
              `${invalid} samples exceed the signed 16-bit range. Verify the log in Blackbox Explorer before acting on vibration warnings.`,
            ],
            [],
            [],
            [],
          );
      }
    }
    const m = mag3(tr, 20000),
      h = hp(m),
      rel = sd(h.v) / Math.abs(mean(m.v)),
      w = winrms(h),
      md = med(w.v),
      bad = rel > 0.25,
      warn = rel > 0.1;
    return T(
      // Select the matching value for this normal or fallback state.
      bad ? "bad" : warn ? "warn" : "ok",
      65,
      ti,
      bad
        ? "Yes, the accelerometer shows strong fast shaking."
        : warn
          ? "Mild shaking detected. Keep an eye on it."
          : "No clear vibration problem.",
      [
        `Fast shaking is ${(rel * 100).toFixed(0)}% of the average acceleration (under 10% is healthy).`,
        "This is an estimate: low logging rates hide vibration, so a clean result here is less certain.",
      ],
      bad || warn
        ? [
            "Check and balance props, and replace damaged ones.",
            "Check motor bearings and bell screws.",
            "Soft-mount the flight controller and secure wires.",
          ]
        : [],
      [{ name: "Shaking strength", t: w.t, v: w.v, color: "--c1" }],
      regs(w.t, w.v, md * 2.5),
    );
  },
  // Run this osc helper and return or update the value used by the analyzer.
  osc() {
    const ti = "Oscillation / wobble",
      tr = tri([
        /^GYR\.Gyr[XYZ]$/,
        /^IMU\.Gyr[XYZ]$/,
        /^gyroADC\[\d\]/,
        /angular_velocity.*xyz\[\d\]/,
        /sensor_gyro.*\.[xyz]$/,
      ]);
    // Use this fallback when the required flight-log channel is missing.

    if (!tr) return NA(ti, "no gyro data found.");
    const h = hp(mag3(tr, 20000)),
      w = winrms(h),
      md = med(w.v) || 1e-9,
      ratio = arrMax(w.v) / md,
      bad = ratio > 6,
      warn = ratio > 3;
    return T(
      // Select the matching value for this normal or fallback state.
      bad ? "bad" : warn ? "warn" : "ok",
      65,
      ti,
      bad
        ? "Yes, there are strong bursts of fast wobble in the flight."
        : warn
          ? "Some short wobble bursts happened."
          : "No. The gyro stayed smooth for the whole flight.",
      [
        `The worst second was ${ratio.toFixed(1)}× rougher than a normal second (under 3× is normal).`,
      ],
      bad || warn
        ? [
            "Lower P and D gains a little (or lower the filter cutoff) and re-test.",
            "Look at the red zones: if they match big stick moves it is a tune issue; if they appear at steady throttle it is vibration or a bad prop.",
            "Check motors and props (see the Vibration card).",
            "Betaflight/INAV: check gyro lowpass and D-term filters.",
          ]
        : [],
      [{ name: "Gyro roughness", t: w.t, v: w.v, color: "--c1" }],
      regs(w.t, w.v, md * 3),
    );
  },
  // Run this motors helper and return or update the value used by the analyzer.
  motors() {
    const ti = "Motors and ESC balance",
      ks = [
        /^motor\[\d\]/,
        /^RCOU\.C[1-4]$/,
        /actuator_outputs.*output\[[0-3]\]/,
      ]
        .map((re) =>
          Object.keys(D.S)
            .filter((k) => re.test(k))
            .sort(),
        )
        .find((a) => a.length >= 4);
    // Use this fallback when the required flight-log channel is missing.

    if (!ks) return NA(ti, "no motor output channels found.");
    if (
      /PX4/i.test(D.fw) &&
      [0, 1, 2, 3].every((i) => D.S[`motor[${i}]`])
    ) {
      const motorKeys = [0, 1, 2, 3].map((i) => `motor[${i}]`),
        outputs = motorKeys.map((k) => D.S[k]),
        P = outputs.map((s, i) => ({
          name: `PX4 motor command ${i + 1}`,
          ...ds(s, 4000),
          color: ["--c1", "--c2", "--c3", "--muted"][i],
        })),
        summaries = outputs.map((s, i) => {
          const atMax =
            s.v.filter((v) => v >= 1 - 1e-6).length / s.v.length;
          return `Motor command ${i + 1}: average ${mean(s.v).toFixed(3)}, maximum ${arrMax(s.v).toFixed(3)}, reached normalized 1.000 in ${(atMax * 100).toFixed(1)}% of samples.`;
        });
      return T(
        "info",
        0,
        "PX4 motor commands",
        "These are PX4's normalized motor command values, not measured motor speed or torque. Command differences alone do not establish a hardware fault.",
        summaries,
        [],
        P,
      );
    }
    const S4 = ks.slice(0, 4).map((k) => ds(D.S[k], 4000)),
      n = Math.min(...S4.map((s) => s.v.length)),
      all = S4.flatMap((s) => s.v.slice(0, n)),
      lo = pct(all, 0.02),
      hi = pct(all, 0.995),
      rg = hi - lo || 1,
      outputMin = Math.min(...all),
      outputMax = Math.max(...all),
      motorCeiling =
        outputMin >= 900 && outputMax <= 2200
          ? 2000
          : outputMin >= -1.1 && outputMax <= 1.1
            ? 1
            : outputMin >= 0 && outputMax <= 1100
              ? 1000
              : outputMin >= 0 && outputMax <= 2200
                ? 2000
                : null,
      saturationThreshold =
        motorCeiling === null ? null : motorCeiling * 0.97;
    const mm = S4.map((s) => mean(s.v.slice(0, n))),
      imb = (arrMax(mm) - arrMin(mm)) / rg,
      top = imb > 0.005 ? mm.indexOf(arrMax(mm)) + 1 : null;
    let satCount = 0;
    const smax = [];

    for (let i = 0; i < n; i++) {
      const m = Math.max(...S4.map((s) => s.v[i]));
      smax.push(m);
      // Apply this branch only when the analyzer state matches this case.

      if (saturationThreshold !== null && m >= saturationThreshold) satCount++;
    }
    const sat = saturationThreshold === null ? null : satCount / n,
      bad = imb > 0.35 || (sat !== null && sat > 0.25),
      warn = imb > 0.2 || (sat !== null && sat > 0.08);
    return T(
      // Select the matching value for this normal or fallback state.
      bad ? "bad" : warn ? "warn" : "ok",
      75,
      ti,
      bad
        ? "Yes, the motors are not sharing the work evenly or are running out of power."
        : warn
          ? "Slight imbalance or limited power headroom."
          : sat === null
            ? "The motors are balanced, but their absolute power headroom cannot be assessed from these channels."
            : "No. The four motors share the load evenly with headroom to spare.",
      [
        top
          ? `Motor ${top} worked hardest; the gap between the busiest and laziest motor is ${(imb * 100).toFixed(0)}% of the output range (under 20% is normal).`
          : `The four motors had effectively equal average outputs (spread ${(imb * 100).toFixed(1)}% of the output range).`,
        sat === null
          ? "Absolute motor saturation could not be assessed because the output range is unknown."
          : `Time spent with a motor at or near maximum: ${(sat * 100).toFixed(0)}%.`,
        `Average output per motor: ${mm.map((x, i) => "M" + (i + 1) + " " + x.toFixed(0)).join(", ")}.`,
      ],
      bad || warn
        ? [
            "Check the busiest motor’s prop, bearing and motor screws; a bent prop or weak motor makes its neighbours compensate.",
            "Check the weight balance (centre of gravity) and battery position.",
            "If a motor sits at maximum often, the drone is overweight or the battery is too weak; reduce weight or use a stronger battery.",
            "Check ESC calibration and motor direction/order.",
          ]
        : [],
      S4.map((s, i) => ({
        name: "Motor " + (i + 1),
        t: s.t.slice(0, n),
        v: s.v.slice(0, n),
        color: ["--c1", "--c2", "--c3", "--muted"][i],
      })),
      saturationThreshold === null
        ? []
        : regs(S4[0].t.slice(0, n), smax, saturationThreshold),
    );
  },
  // Run this batt helper and return or update the value used by the analyzer.
  batt() {
    const ti = "Battery and power",
      vg = G(/^BAT\.Volt$|vbatLatest|^vbat|voltage_v$/i);
    // Apply this check because the battery or power sample affects the result.

    if (!vg) return NA(ti, "no battery voltage found.");
    const s = ds(vg, 6000),
      vmax = arrMax(s.v),
      cg = G(CUR),
      // Select the matching value for this normal or fallback state.
      cs = cg ? align(s, ds(cg, 6000)) : null;
    // Apply this branch only when the analyzer state matches this case.

    if (vmax < 0.5) {
      const fm = fam(),
        sw =
          fm === "ap"
            ? [
                "BATT_MONITOR=4 (or 3)|enable analog voltage/current monitor",
                "BATT_VOLT_PIN|verify it matches your FC power port ADC pin",
                "BATT_VOLT_MULT|verify voltage divider scale is not 0",
              ]
            : fm === "px4"
              ? [
                  "BAT1_SOURCE=0|enable Power Module monitoring",
                  "BAT1_V_CHANNEL|verify ADC voltage channel matches your board",
                  "BAT1_V_DIV|check voltage divider is non-zero",
                ]
              : [
                  "feature VBAT / voltage_meter=ADC|enable onboard VBAT ADC voltage monitoring",
                  "vbat_scale|verify voltage scale is set properly (default ~110)",
                ];
      return T(
        "warn",
        95,
        ti,
        "Battery voltage reads 0.0 V for the entire flight. This is NOT an empty battery—the flight controller received no voltage signal from the battery voltage sensor.",
        [
          "Voltage stayed at 0.0 V across the full flight log (max " +
            vmax.toFixed(2) +
            " V).",
          "Sensor causing this: Power Module / ESC VBAT voltage sensor (resistive voltage divider) or the Flight Controller VBAT ADC input pin.",
          "Why it is affected: disconnected or broken VBAT sense wire / 6-pin power module cable, unsoldered VBAT pad, damaged voltage-divider resistor or ADC pin on the FC, or disabled/wrong battery monitor pin setting in firmware.",
        ],
        [
          "Inspect the Power Module cable (6-pin) or 4-in-1 ESC harness VBAT wire for loose pins or breaks.",
          "Check with a multimeter that battery voltage reaches the Power Module / FC VBAT pad (and 0–3.3 V on the FC ADC sense pin).",
          "Verify the firmware battery monitor is enabled and mapped to the correct ADC voltage pin.",
          "If the VBAT pad has full voltage but the FC still logs 0.0 V with correct config, the FC voltage divider or ADC input pin is damaged.",
        ],
        [
          { name: "Battery (V)", ...s, color: "--c1" },
          // Select the matching value for this normal or fallback state.
          ...(cs ? [{ name: "Current (A)", ...cs, color: "--c2" }] : []),
        ],
        [],
        { sw },
      );
    }
    const v0 = s.v[0],
      vEnd = s.v.at(-1),
      vmin = arrMin(s.v),
      tmin = s.t[s.v.indexOf(vmin)];
    const saw = [
      `Recorded pack voltage: first ${v0.toFixed(2)} V at ${fT(s.t[0])}, minimum ${vmin.toFixed(2)} V at ${fT(tmin)}, and last ${vEnd.toFixed(2)} V at ${fT(s.t.at(-1))}.`,
      `The first-to-minimum drop was ${(v0 - vmin).toFixed(2)} V (${(((v0 - vmin) / v0) * 100).toFixed(1)}%). Cell count is not established by this voltage trace, so per-cell voltage and cell-level health are unavailable.`,
    ];
    // Apply this branch only when the analyzer state matches this case.

    if (cs) {
      saw.push(
        `Recorded peak current: ${arrMax(cs.v).toFixed(2)} A.`,
      );
    }
    return T(
      "info",
      0,
      ti,
      "Pack-level voltage and current are recorded. Cell count and cell-level health cannot be determined from this trace alone.",
      saw,
      [],
      [
        { name: "Battery (V)", ...s, color: "--c1" },
        // Select the matching value for this normal or fallback state.
        ...(cs ? [{ name: "Current (A)", ...cs, color: "--c2" }] : []),
      ],
    );
  },
  // Run this gps helper and return or update the value used by the analyzer.
  gps() {
    const ti = "GPS quality",
      sg = G(/^GPS\.NSats$|satellites_used|GPS_numSat|numSat/i),
      hg = G(/^GPS\.HDop$|hdop|^eph$|vehicle_gps_position.*eph/i);
    // Validate the geographic sample before it affects distance or map calculations.

    if (!sg && !hg) return NA(ti, "no GPS data found.");
    const saw = [];
    let bad = false,
      warn = false,
      P = [],
      Rg = [];
    // Apply this branch only when the analyzer state matches this case.

    if (sg) {
      const s = ds(sg, 4000),
        mn = arrMin(s.v),
        av = mean(s.v);
      saw.push(
        `Satellites: average ${av.toFixed(0)}, lowest ${mn.toFixed(0)} (aim for 10 or more).`,
      );
      // Apply this branch only when the analyzer state matches this case.

      if (av < 6) bad = true;
      // Handle this alternate state after the earlier condition did not match.
      else if (mn < 6) warn = true;
      P.push({ name: "Satellites", ...s, color: "--c1" });
      Rg = regs(
        s.t,
        s.v.map((x) => -x),
        -6,
      );
    }
    // Apply this branch only when the analyzer state matches this case.

    if (hg) {
      const s = ds(hg, 4000),
        mx = arrMax(s.v);
      saw.push(
        `HDOP (position error, lower is better): worst ${mx.toFixed(1)} (under 1.5 is good, above 2 is poor).`,
      );
      // Apply this branch only when the analyzer state matches this case.

      if (mx > 2.5 && mean(s.v) > 2) bad = true;
      // Handle this alternate state after the earlier condition did not match.
      else if (mx > 2) warn = true;
      P.push({ name: "HDOP", ...s, color: "--c2" });
    }
    return T(
      // Select the matching value for this normal or fallback state.
      bad ? "bad" : warn ? "warn" : "ok",
      80,
      ti,
      bad
        ? "Yes, GPS quality was poor for much of the flight."
        : warn
          ? "GPS dipped at some moments."
          : "No. GPS was solid.",
      saw,
      bad || warn
        ? [
            "Fly in open sky and wait for a good lock before arming.",
            "Keep the GPS away from the video transmitter and power wires; use a mast.",
            "Check the GPS cable and connector.",
          ]
        : [],
      P,
      Rg,
    );
  },
};
const names = {
  mag: 1,
  vib: 1,
  osc: 1,
  motors: 1,
  batt: 1,
  gps: 1,
  events: 1,
  scan: 1,
  alt: 1,
};
// Run this rootCause helper and return or update the value used by the analyzer.

function rootCause(R) {
  // Run this b helper and return or update the value used by the analyzer.
  const b = (id) => R[id] && (R[id].v === "bad" || R[id].v === "warn"),
    o = [];
  // Apply this branch only when the analyzer state matches this case.

  if (R.mag && R.mag.link)
    o.push(
      "Current in your power wires is bending the compass reading. When you throttle up, the heading estimate drifts, which causes yaw drift or “toilet bowl” circling.",
    );
  // Apply this branch only when the analyzer state matches this case.

  if (b("vib") && b("motors"))
    o.push(
      "Vibration plus uneven motors usually points to a bent or unbalanced prop, or a worn motor bearing, on the busiest motor.",
    );
  // Apply this branch only when the analyzer state matches this case.

  if (b("vib") && b("osc"))
    o.push(
      "The wobble bursts probably come from vibration reaching the gyro, so fix props and mounting before changing the tune.",
    );
  // Apply this branch only when the analyzer state matches this case.

  if (b("batt") && b("motors"))
    o.push(
      "A weak or sagging battery combined with maxed-out motors means the drone lacks power headroom: reduce weight or use a stronger pack.",
    );
  // Validate the geographic sample before it affects distance or map calculations.

  if (b("gps") && b("mag"))
    o.push(
      "GPS and compass trouble together often come from the same cause: electrical noise near the GPS/compass module.",
    );
  return o;
}

/* ---------- rendering ---------- */
// Run this E helper and return or update the value used by the analyzer.

const E = (t, c, h) => {
  const e = document.createElement(t);
  // Apply this branch only when the analyzer state matches this case.

  if (c) e.className = c;
  // Skip missing or invalid values so they do not distort the analysis.

  if (h != null) e.innerHTML = h;
  return e;
};
// Run this li helper and return or update the value used by the analyzer.

const li = (a) => a.map((x) => `<li>${x}</li>`).join("");
const LBL = {
  bad: "Problem found",
  warn: "Possible problem",
  ok: "All fine",
  na: "No data",
  info: "Info",
};
// Build and update the visible UI content for the requested state.

function render(R, ids, tg) {
  const out = tg || $("#ans");
  out.innerHTML = "";
  // Apply this branch only when the analyzer state matches this case.

  if (!tg) redraws = redraws.filter((f) => f.s !== AS_);
  const qv = $("#q").value.trim();
  // Apply this branch only when the analyzer state matches this case.

  if (qv && !tg) {
    const b = E("div", "sum");
    b.innerHTML = "<b>Your question:</b> ";
    b.append(document.createTextNode(qv));
    b.append(
      document.createTextNode(
        "  I looked at: " + ids.map((i) => R[i].title).join("; ") + ".",
      ),
    );
    out.append(b);
  }
  const row = E("div", "row");
  const cp = E("button", null, "Copy summary for Claude (AI deep dive)"),
    pr = E("button", null, "Print or save report");
  cp.onclick = async () => {
    const txt =
      // Select the matching value for this normal or fallback state.
      `I flew a ${D.fw} drone. ${qv ? "My question: " + qv + ". " : ""}My log analyzer found:\n` +
      ids
        .map(
          (i) =>
            `- ${R[i].title}: ${LBL[R[i].v]}. ${R[i].say} ${R[i].saw.join(" ")}`,
        )
        .join("\n") +
      "\nExplain the root cause in simple words and what to fix first.";
    try {
      await navigator.clipboard.writeText(txt);
      cp.textContent = "Copied. Paste it into Claude.";
    } catch (e) {
      prompt("Copy this:", txt);
    }
  };
  pr.onclick = () => print();
  row.append(cp, pr);
  // Apply this branch only when the analyzer state matches this case.

  if (!tg) out.append(row);

  for (const id of ids) {
    const r = R[id],
      card = E("div", "card " + r.v);
    // Select the matching value for this normal or fallback state.
    card.innerHTML = `<div class="top"><h3>${r.title}</h3><span class="tag">${id[0] === "f" && id[1] === "_" ? "Answer" : LBL[r.v]}${r.c ? " · " + r.c + "% sure" : ""}</span></div><p>${EXPL[id] || ""}</p><p class="say">${r.v === "bad" || r.v === "warn" ? "<b>Root cause: </b>" : ""}${r.say}</p>`;
    // Continue only while enough samples or items are available.

    if (r.saw.length || r.fix.length) {
      const sw =
          r.v === "bad" || r.v === "warn"
            ? [...(r.sw || []), ...((PF[id] || {})[fam()] || [])]
            : null,
        c = E("div", "cols");
      c.innerHTML = `<div><h4>What your data shows</h4><ul>${li(r.saw)}</ul></div>${
        r.fix.length || sw
          ? // Choose the empty-data result or fallback for the current view.
            `<div>${r.fix.length ? `<h4>Hardware checks</h4><ol>${li(r.fix)}</ol>` : ""}${
              sw
                ? `<h4>Software settings (${D.fw.split(" ")[0]})</h4><ul>${sw
                    .map((x) => {
                      const [a, b] = x.split("|");
                      // Select the matching value for this normal or fallback state.
                      return `<li><code>${a}</code>${b ? ' <span class="muted">' + b + "</span>" : ""}</li>`;
                    })
                    .join(
                      "",
                    )}</ul><p class="muted">These are starting values, not guarantees. Change one setting at a time and test fly. Names can differ between firmware versions.</p>`
                : ""
            }</div>`
          : ""
      }`;
      card.append(c);
    }
    const sr =
      r.v === "bad" || r.v === "warn"
        ? (SRC[id] || []).filter((x) => x[0] === fam())
        : [];
    // Continue only while enough samples or items are available.

    if (sr.length)
      card.append(
        E(
          "p",
          "muted",
          "<b>Where this advice comes from:</b> " +
            sr
              .map(
                (x) =>
                  `<a href="${x[2]}" target="_blank" rel="noopener">${x[1]}</a>`,
              )
              .join(", "),
        ),
      );
    // Continue only while enough samples or items are available.

    if (r.P.length) {
      const w = E("div", "chart"),
        cv = E("canvas");
      w.append(cv);
      card.append(w);
      card.append(
        E(
          "p",
          "muted",
          "<b>How to read this graph:</b> Hover to see values. Scroll over the plot to zoom (scroll over the axis numbers or outside the plot to move the page), drag to pan, double-click to reset. " +
            (GR[id] || "") +
            (r.Rg.length
              ? " Red zones mark where the problem is strongest."
              : ""),
        ),
      );
      {
        // Run this f helper and return or update the value used by the analyzer.
        const f = () => draw(cv, r.P, r.Rg);
        f.s = AS_;
        f.cv = cv;
        redraws = redraws.filter((x) => !x.cv || x.cv.isConnected);
        redraws.push(f);
      }
    }
    out.append(card);
  }
  redraws = redraws.filter((entry) => entry.cv && entry.cv.isConnected);
  redraws.forEach((entry) => {
    if (entry.cv.offsetParent) entry();
  });
}
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => {
  redraws = redraws.filter((entry) => entry.cv && entry.cv.isConnected);
  redraws.forEach((entry) => {
    if (entry.cv.offsetParent) entry();
  });
});

/* ---------- extra checks: events, scan every channel, your channels ---------- */
let sel = new Set();
// Run this qchan helper and return or update the value used by the analyzer.

function qchan(q) {
  // Stop this branch when the required data or view is unavailable.

  if (!D) return;
  // Run this n helper and return or update the value used by the analyzer.
  const n = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

  for (const w of q.split(/[\s,;]+/)) {
    const x = n(w);
    // Continue only while enough samples or items are available.

    if (x.length < 4) continue;
    Object.keys(D.S)
      .filter((k) => n(k) === x)
      // Run this callback for each matching item and update the current result or UI.
      .forEach((k) => sel.add(k));
  }
}
checks.events = () => {
  const ti = "Errors, failsafes and flight messages";
  // Stop this branch when the required data or view is unavailable.

  if (!D.msgs)
    return NA(
      ti,
      "this log type does not store text messages. Use an ArduPilot .bin or PX4 .ulg file for this.",
    );
  const m = D.msgs.filter((x) =>
    /fail|err|crash|critical|lost|bad|unhealth|ekf|brown|batter|gps|compass|glitch|warn|disarm/i.test(
      x.s,
    ),
  );
  return m.length
    ? T(
        "warn",
        70,
        ti,
        // Choose the empty-data result or fallback for the current view.
        `The flight controller logged ${m.length} warning or error message${m.length > 1 ? "s" : ""}. Read them in time order: the first one is usually the trigger and the later ones are side effects.`,
        // Select the matching value for this normal or fallback state.
        m.slice(0, 15).map((x) => `${isNaN(x.t) ? "?" : fT(x.t)}  ${x.s}`),
        [
          "Search each message text in your firmware’s docs or forum.",
          "Fix the earliest message first, then fly again and re-check.",
          "Compare the time of each message with the graphs of the other checks.",
        ],
      )
    : T(
        "ok",
        80,
        ti,
        "No warnings or errors were logged.",
        [`${D.msgs.length} normal messages in the log.`],
        [],
      );
};
checks.scan = () => {
  const ti = "All-channel scan",
    ks = Object.keys(D.S).slice(0, 600),
    hits = [];

  for (const k of ks) {
    const s = ds(D.S[k], 3000),
      v = s.v,
      n = v.length;
    // Apply this branch only when the analyzer state matches this case.

    if (n < 30) continue;
    const mu = mean(v),
      d = sd(v);
    // Stop this branch when the required data or view is unavailable.

    if (!d) continue;
    let c = 0,
      mx = 0,
      at = 0;

    for (let i = 0; i < n; i++) {
      const z = Math.abs(v[i] - mu) / d;
      // Apply this branch only when the analyzer state matches this case.

      if (z > 7) {
        c++;
        // Apply this branch only when the analyzer state matches this case.

        if (z > mx) {
          mx = z;
          at = i;
        }
      }
    }
    // Apply this branch only when the analyzer state matches this case.

    if (c > 0 && c <= Math.max(3, n * 0.01))
      hits.push({ k, c, mx, t: s.t[at], s });
  }
  hits.sort((a, b) => b.mx - a.mx);
  const top = hits.slice(0, 8);
  return T(
    // Choose the empty-data result or fallback for the current view.
    top.length ? "warn" : "ok",
    60,
    ti,
    top.length
      ? `I scanned ${ks.length} channels and found sudden spikes in ${hits.length}. Spikes are not always faults, but a spike right before a problem is a strong clue.`
      : `I scanned ${ks.length} channels and found no sudden spikes.`,
    top.map(
      (h) =>
        // Select the matching value for this normal or fallback state.
        `<b>${h.k}</b>: ${h.c} spike${h.c > 1 ? "s" : ""}, biggest at ${fT(h.t)} (${h.mx.toFixed(0)}× the normal swing)`,
    ),
    top.length
      ? [
          "Tick these channels under “Pick any channels yourself” to see them.",
          "Compare spike times with the Errors and Battery cards.",
          "A spike in one sensor only, with others calm, usually means a sensor or wiring glitch.",
        ]
      : [],
    top.slice(0, 3).map((h, i) => ({
      name: h.k,
      ...h.s,
      color: ["--c1", "--c2", "--c3"][i],
    })),
    top.slice(0, 3).map((h) => [h.t - 0.3, h.t + 0.3]),
  );
};
checks.custom = () => {
  const ti = "Your chosen channels",
    ks = [...sel].filter((k) => D.S[k]).slice(0, 8);
  // Stop or fall back when the required data is empty.

  if (!ks.length) return NA(ti, "no matching channel was selected.");
  const P = [],
    saw = [],
    ss = ks.map((k) => ds(D.S[k], 4000));
  // Run this callback for each matching item and update the current result or UI.
  ks.forEach((k, i) => {
    const v = ss[i].v;
    P.push({ name: k, ...ss[i], color: ["--c1", "--c2", "--c3"][i % 3] });
    saw.push(
      `<b>${k}</b>: lowest ${fmt(arrMin(v))}, highest ${fmt(arrMax(v))}, average ${fmt(mean(v))}, typical swing ${fmt(sd(v))}`,
    );
  });

  for (let i = 0; i < Math.min(4, ks.length); i++)
    for (let j = i + 1; j < Math.min(4, ks.length); j++) {
      const r = pear(ss[i].v, align(ss[i], ss[j]).v);
      saw.push(
        // Select the matching value for this normal or fallback state.
        `${ks[i]} and ${ks[j]}: ${Math.abs(r) > 0.7 ? (r > 0 ? "move together" : "move in opposite directions") : Math.abs(r) > 0.4 ? "weakly related" : "not related"} (r = ${r.toFixed(2)})`,
      );
    }
  return T(
    "info",
    0,
    ti,
    "Here is each channel you picked, with its range and how the channels relate. Strongly related channels often share a cause.",
    saw,
    [],
    P,
    [],
  );
};
// Run this plotSel helper and return or update the value used by the analyzer.

function plotSel() {
  qs = [];
  // Apply this branch only when the analyzer state matches this case.

  if (sel.size) render({ custom: checks.custom() }, ["custom"], $("#chp"));
  // Apply this branch only when the analyzer state matches this case.
  else ($("#chp") || $("#ans")).innerHTML = "";
}
// Find and return available items or channels for the requested view.

function chanList() {
  [
    ["A", selA],
    ["B", selB],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([n, st]) => {
    const box = $("#cl" + n);
    box.innerHTML = "";
    // Stop this branch when the required data or view is unavailable.

    if (!D) return;
    const q = $("#cs" + n).value.toLowerCase(),
      gr = {};
    Object.keys(D.S)
      .filter((k) => k.toLowerCase().includes(q))
      // Run this callback for each matching item and update the current result or UI.
      .forEach((k) => {
        const g = k.includes(".")
          ? k.split(".")[0]
          : k.replace(/\[.*|\s*\(.*/, "");
        (gr[g] ??= []).push(k);
      });
    Object.keys(gr)
      .sort()
      .slice(0, 200)
      // Run this callback for each matching item and update the current result or UI.
      .forEach((g) => {
        const d = E("details"),
          sm = E(
            "summary",
            null,
            // Choose the empty-data result or fallback for the current view.
            `${g} <span class="muted">${GDESC[g] ? "· " + GDESC[g] + " " : ""}${/^[a-z]/.test(g) && !/Ardu/.test(D.fw) ? "· raw log data " : ""}(${gr[g].length})</span>`,
          );
        d.append(sm);
        // Apply this branch only when the analyzer state matches this case.

        if (q || gr[g].some((k) => st.has(k))) d.open = true;
        // Run this callback for each matching item and update the current result or UI.
        gr[g].slice(0, 80).forEach((k) => {
          const l = E("label", "cr"),
            c = E("input");
          c.type = "checkbox";
          c.checked = st.has(k);
          c.onchange = () => {
            // Select the matching enabled or disabled UI value.
            c.checked ? st.add(k) : st.delete(k);
            plotAB();
          };
          l.append(
            c,
            E(
              "span",
              null,
              // Choose the empty-data result or fallback for the current view.
              (k.startsWith(g + ".") ? k.slice(g.length + 1) : k) +
                // Select the matching value for this normal or fallback state.
                (fdesc(k) ? " — " + fdesc(k) : ""),
            ),
          );
          d.append(l);
        });
        box.append(d);
      });
    box.append(
      E(
        "p",
        "muted",
        `${Object.keys(gr).length} groups. Ticked channels draw in Graph ${n}.`,
      ),
    );
  });
}
// Run this callback for each matching item and update the current result or UI.
["A", "B"].forEach((n) => ($("#cs" + n).oninput = chanList));

const AM = {
    0: "Stabilize",
    1: "Acro",
    2: "AltHold",
    3: "Auto",
    4: "Guided",
    5: "Loiter",
    6: "RTL",
    7: "Circle",
    9: "Land",
    11: "Drift",
    13: "Sport",
    15: "AutoTune",
    16: "PosHold",
    17: "Brake",
    21: "SmartRTL",
  },
  PM = {
    0: "Manual",
    1: "Altitude",
    2: "Position",
    3: "Mission",
    4: "Hold",
    5: "Return",
    10: "Acro",
    12: "Descend",
    14: "Offboard",
    15: "Stabilized",
    17: "Takeoff",
    18: "Land",
  };
const INAV_NAV_STATE = {
  0: "Off",
  1: "Idle",
  2: "AltHold",
  3: "AltHold",
  6: "PosHold 3D",
  7: "PosHold 3D",
  8: "RTH",
  9: "RTH",
  10: "RTH",
  11: "RTH",
  12: "RTH",
  13: "RTH",
  14: "RTH",
  15: "Waypoint",
  16: "Waypoint",
  17: "Waypoint",
  18: "Waypoint",
  19: "Waypoint",
  20: "Waypoint",
  21: "Waypoint",
  22: "Emergency Land",
  23: "Emergency Land",
  24: "Emergency Land",
  25: "Launch",
  26: "Launch",
  28: "Launch",
  29: "Cruise 2D",
  30: "Cruise 2D",
  31: "Cruise 2D",
  32: "Cruise 3D",
  33: "Cruise 3D",
  34: "Cruise 3D",
};
const BF_MODE_FLAGS_PRE_3_3 = [
    "ARM",
    "ANGLE",
    "HORIZON",
    "BARO",
    "ANTIGRAVITY",
    "MAG",
    "HEADFREE",
    "HEADADJ",
    "CAMSTAB",
    "CAMTRIG",
    "GPSHOME",
    "GPSHOLD",
    "PASSTHRU",
    "BEEPER",
    "LEDMAX",
    "LEDLOW",
    "LLIGHTS",
    "CALIB",
    "GOV",
    "OSD",
    "TELEMETRY",
    "GTUNE",
    "SONAR",
    "SERVO1",
    "SERVO2",
    "SERVO3",
    "BLACKBOX",
    "FAILSAFE",
    "AIRMODE",
    "3DDISABLE",
    "FPVANGLEMIX",
    "BLACKBOXERASE",
    "CAMERA1",
    "CAMERA2",
    "CAMERA3",
    "FLIPOVERAFTERCRASH",
    "PREARM",
  ],
  BF_MODE_FLAGS_POST_3_3 = [
    "ARM",
    "ANGLE",
    "HORIZON",
    "MAG",
    "BARO",
    "GPSHOME",
    "GPSHOLD",
    "HEADFREE",
    "PASSTHRU",
    "RANGEFINDER",
    "FAILSAFE",
    "GPSRESCUE",
    "ANTIGRAVITY",
    "HEADADJ",
    "CAMSTAB",
    "CAMTRIG",
    "BEEPER",
    "LEDMAX",
    "LEDLOW",
    "LLIGHTS",
    "CALIB",
    "GOV",
    "OSD",
    "TELEMETRY",
    "GTUNE",
    "SERVO1",
    "SERVO2",
    "SERVO3",
    "BLACKBOX",
    "AIRMODE",
    "3D",
    "FPVANGLEMIX",
    "BLACKBOXERASE",
    "CAMERA1",
    "CAMERA2",
    "CAMERA3",
    "FLIPOVERAFTERCRASH",
    "PREARM",
    "BEEPGPSCOUNT",
    "VTXPITMODE",
    "USER1",
    "USER2",
    "USER3",
    "USER4",
    "PIDAUDIO",
    "ACROTRAINER",
    "VTXCONTROLDISABLE",
    "LAUNCHCONTROL",
  ],
  BF_MODE_FLAGS_2025_12 = [
    "ARM",
    "ANGLE",
    "HORIZON",
    "MAG",
    "ALTHOLD",
    "HEADFREE",
    "CHIRP",
    "PASSTHRU",
    "FAILSAFE",
    "POSHOLD",
    "GPSRESCUE",
    "ANTIGRAVITY",
    "HEADADJ",
    "CAMSTAB",
    "BEEPER",
    "LEDLOW",
    "CALIB",
    "OSD",
    "TELEMETRY",
    "SERVO1",
    "SERVO2",
    "SERVO3",
    "BLACKBOX",
    "AIRMODE",
    "3D",
    "FPVANGLEMIX",
    "BLACKBOXERASE",
    "CAMERA1",
    "CAMERA2",
    "CAMERA3",
    "FLIPOVERAFTERCRASH",
    "PREARM",
    "BEEPGPSCOUNT",
    "VTXPITMODE",
    "USER1",
    "USER2",
    "USER3",
    "USER4",
    "PIDAUDIO",
    "ACROTRAINER",
    "VTXCONTROLDISABLE",
    "LAUNCHCONTROL",
  ];

function bfVersionAtLeast(fwRev, target) {
  const match = String(fwRev || "").match(
      /(?:^|\D)(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?/,
    ),
    wanted = target.split(".").map(Number);
  if (!match) return false;
  const actual = match.slice(1, 4).map(Number);
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== wanted[i]) return actual[i] > wanted[i];
  }
  return !match[4];
}

function bfModeFlags(fwRev) {
  const hasVersion = /(?:^|\D)\d+\.\d+\.\d+/.test(String(fwRev || "")),
    atLeast = (version) => !hasVersion || bfVersionAtLeast(fwRev, version);
  if (bfVersionAtLeast(fwRev, "2025.12.0")) {
    const flags = [...BF_MODE_FLAGS_2025_12];
    if (bfVersionAtLeast(fwRev, "2026.6.0"))
      flags.splice(flags.indexOf("ANTIGRAVITY"), 0, "AUTOPILOT");
    return flags;
  }

  const flags = !hasVersion || bfVersionAtLeast(fwRev, "3.3.0")
    ? [...BF_MODE_FLAGS_POST_3_3]
    : [...BF_MODE_FLAGS_PRE_3_3];
  if (hasVersion && !bfVersionAtLeast(fwRev, "3.4.0"))
    flags.splice(flags.indexOf("GPSRESCUE"), 1);
  if (atLeast("3.5.0")) {
    [
      "RANGEFINDER",
      "CAMTRIG",
      "LEDMAX",
      "LLIGHTS",
      "GOV",
      "GTUNE",
    ].forEach((flag) => flags.splice(flags.indexOf(flag), 1));
  }
  if (atLeast("4.0.0"))
    ["BARO", "GPSHOME", "GPSHOLD"].forEach((flag) =>
      flags.splice(flags.indexOf(flag), 1),
    );
  if (
    !bfVersionAtLeast(fwRev, "3.2.0") &&
    flags.includes("ANTIGRAVITY")
  )
    flags.splice(flags.indexOf("ANTIGRAVITY"), 1);
  return flags;
}

function bfModeName(v, fwRev) {
  const m = Math.max(0, Math.round(v) || 0),
    has = (bit) => Math.floor(m / 2 ** bit) % 2 === 1,
    flags = bfModeFlags(fwRev),
    labels = {
      ANGLE: "Angle",
      HORIZON: "Horizon",
      MAG: "Mag",
      BARO: "AltHold",
      ALTHOLD: "AltHold",
      GPSHOME: "GPS Home",
      GPSHOLD: "GPS Hold",
      HEADFREE: "HeadFree",
      PASSTHRU: "Passthru",
      FAILSAFE: "Failsafe",
      GPSRESCUE: "GPS Rescue",
      POSHOLD: "PosHold",
      CHIRP: "Chirp",
      ANTIGRAVITY: "Anti-Gravity",
      AUTOPILOT: "Autopilot",
      LAUNCHCONTROL: "Launch Control",
      FLIPOVERAFTERCRASH: "Flip Over After Crash",
      ACROTRAINER: "Acro Trainer",
    },
    a = flags
      .map((flag, bit) => (has(bit) && labels[flag] ? labels[flag] : null))
      .filter(Boolean);
  return a.length ? a.join(" + ") : has(0) ? "Acro" : "Disarmed";
}
// Run this inavModeName helper and return or update the value used by the analyzer.

function inavModeName(v) {
  const m = Math.max(0, Math.round(v) || 0),
    has = (bit) => Math.floor(m / 2 ** bit) % 2 === 1;
  // Apply this branch only when the analyzer state matches this case.

  if (!m) return "Disarmed";
  // Handle this AI or Ollama state without changing the chat flow.

  if (has(18)) return "Failsafe";
  // Apply this branch only when the analyzer state matches this case.

  if (has(8)) return "RTH";
  // Apply this branch only when the analyzer state matches this case.

  if (has(19)) return "Waypoint";
  // Apply this branch only when the analyzer state matches this case.

  if (has(14)) return "Launch";
  // Apply this branch only when the analyzer state matches this case.

  if (has(44)) return has(3) ? "Cruise 3D" : "Cruise 2D";
  // Apply this branch only when the analyzer state matches this case.

  if (has(9) && has(3)) return "PosHold 3D";
  // Apply this branch only when the analyzer state matches this case.

  if (has(9)) return "PosHold";
  // Apply this branch only when the analyzer state matches this case.

  if (has(10)) return "Manual";
  if (has(43)) return "Turtle";
  if (has(35)) return "Course Hold";
  if (has(36)) return "Braking";
  if (has(45)) return "AutoLevel";
  if (has(47)) return "Soaring";
  const a = [];
  // Apply this branch only when the analyzer state matches this case.

  if (has(3)) a.push("AltHold");
  // Apply this branch only when the analyzer state matches this case.

  if (has(1)) a.push("Angle");
  // Handle this alternate state after the earlier condition did not match.
  else if (has(2)) a.push("Horizon");
  // Apply this branch only when the analyzer state matches this case.

  if (has(4)) a.push("HeadingHold");
  // Apply this branch only when the analyzer state matches this case.

  if (has(5)) a.push("HeadFree");
  // Choose the empty-data result or fallback for the current view.
  return a.length ? a.join(" + ") : m & 1 ? "Acro" : "Disarmed";
}
// Run this modesOf helper and return or update the value used by the analyzer.

function modesOf(d) {
  const isINAV = /INAV/i.test(d.fw) || !!d.S["navState"] || !!d.S["navPos[0]"];
  const isBF =
    !isINAV && (/Betaflight/i.test(d.fw) || !!d.S["flightModeFlags"]);
  let k = null,
    kind = "ap";
  // Apply this branch only when the analyzer state matches this case.

  if (isINAV) {
    // Check the decoded flight mode or status bit before applying the case.

    if (d.S["flightModeFlags"] && d.S["flightModeFlags"].v.some((x) => x > 0)) {
      k = "flightModeFlags";
      kind = "inav_flags";
      // Try this next state after the earlier condition does not match.
    } else if (d.S["navState"]) {
      k = "navState";
      kind = "inav_nav";
      // Try this next state after the earlier condition does not match.
    } else if (d.S["MODE.Mode"]) {
      k = "MODE.Mode";
      kind = "inav_flags";
    }
    // Try this next state after the earlier condition does not match.
  } else if (isBF) {
    k = d.S["flightModeFlags"]
      ? "flightModeFlags"
      : d.S["MODE.Mode"]
        ? "MODE.Mode"
        : null;
    kind = "bf_flags";
    // Use the fallback behavior when none of the earlier cases match.
  } else {
    k = Object.keys(d.S).find((x) =>
      /^MODE\.Mode$|vehicle_status\.nav_state$/i.test(x),
    );
    // Select the matching value for this normal or fallback state.
    kind = /Ardu/i.test(d.fw) ? "ap" : "px4";
  }
  // Stop this branch when the required data or view is unavailable.

  if (!k || !d.S[k]) return [];
  const s = d.S[k],
    // Run this dec helper and return or update the value used by the analyzer.
    dec = (v) =>
      kind === "bf_flags"
        ? bfModeName(v, d.meta && d.meta.fwRev)
        : kind === "inav_flags"
          ? inavModeName(v)
          : kind === "inav_nav"
            ? INAV_NAV_STATE[Math.round(v)] || "Nav " + v
            : kind === "ap"
              ? AM[Math.round(v)] || "Mode " + v
              : PM[Math.round(v)] || "Mode " + v;
  const raw = [];
  // Run this callback for each matching item and update the current result or UI.
  s.v.forEach((v, i) => {
    const n = dec(v);
    // Stop or fall back when the required data is empty.

    if (!raw.length || raw.at(-1).n !== n) raw.push({ v, n, t0: s.t[i] });
  });
  // Run this callback for each matching item and update the current result or UI.
  raw.forEach((m, i) => {
    // Choose the empty-data result or fallback for the current view.
    m.t1 = i < raw.length - 1 ? raw[i + 1].t0 : d.dur;
  });
  return raw;
}
const ALT = [
    [/^CTUN\.BAlt$|^CTUN\.Alt$|^BARO\.Alt$|^POS\.RelHomeAlt$/, 1],
    [/vehicle_local_position\.z$/, -1],
    [/^baroalt/i, 0.01],
    [/^navPos\[2\]/, 0.01],
  ],
  SPD = [
    [/^GPS\.Spd$/, 1],
    [/vehicle_gps_position\.vel_m_s$/, 1],
    [/GPS_speed/i, 1],
  ];
// Run this pickS helper and return or update the value used by the analyzer.

const pickS = (l) => {
  for (const [re, sc] of l) {
    const k = K(re);
    // Apply this branch only when the analyzer state matches this case.

    if (k) return { s: D.S[k], sc };
  }
};
let ovDraw = null;
// Run this overview helper and return or update the value used by the analyzer.

function overview(keepChat) {
  const ov = $("#ov");
  // Apply this branch only when the analyzer state matches this case.

  if (!keepChat) {
    aiHist.A.length = 0;
    aiHist.B.length = 0;
    // Run this callback for each matching item and update the current result or UI.
    ["A", "B"].forEach((s) => {
      const a = document.querySelector("#ans" + s);
      a.classList.remove("askgrid");
      a.innerHTML = '<div class="chatWelcome"></div>';
    });
  }
  const tl = [],
    // Run this NA2 helper and return or update the value used by the analyzer.
    NA2 = (t) =>
      tl.push({
        t,
        b: "Not recorded",
        s: "This log has no matching data.",
        st: "na",
      });
  tl.push({
    t:
      /PX4/i.test(D.fw) && D.S["vehicle_status.arming_state"]
        ? "Armed time"
        : "Recorded time",
    b: fdur(
      /PX4/i.test(D.fw) && D.S["vehicle_status.arming_state"]
        ? armedFlightDur().dur
        : D.dur,
    ),
    s:
      /PX4/i.test(D.fw) && D.S["vehicle_status.arming_state"]
        ? `Recorded log span ${fdur(D.dur)}; duration from PX4 arming-state samples.`
        : D.fw + ", " + Object.keys(D.S).length + " channels",
    st: "info",
  });
  const ms = D.modeSegs || [];
  // Continue only while enough samples or items are available.

  if (ms.length) {
    const a = {};
    // Run this callback for each matching item and update the current result or UI.
    ms.forEach((m) => (a[m.n] = (a[m.n] || 0) + m.t1 - m.t0));
    const u = Object.entries(a).sort((x, y) => y[1] - x[1]);
    tl.push({
      t: "Flight modes",
      // Choose the empty-data result or fallback for the current view.
      b: u.length + " mode" + (u.length > 1 ? "s" : ""),
      s: u
        .slice(0, 6)
        .map(([n, v]) => `${n} ${fModeDur(v)}`)
        .join(", "),
      st: "info",
    });
  } else NA2("Flight modes");
  const AS = altSrc(),
    sp = pickS(SPD);
  let aP = null,
    aP2 = null,
    sP = null;
  // Validate the geographic sample before it affects distance or map calculations.

  if (AS.baro || AS.gps) {
    // Run this f helper and return or update the value used by the analyzer.
    const f = (a) => arrMax(a.v).toFixed(1);
    // Apply this branch only when the analyzer state matches this case.

    if (AS.baro)
      aP = {
        name: "Altitude: barometer (m above start)",
        ...AS.baro,
        color: "--c1",
      };
    // Validate the geographic sample before it affects distance or map calculations.

    if (AS.gps)
      aP2 = { name: "Altitude: GPS (m above start)", ...AS.gps, color: "--c2" };
    tl.push({
      t: "Altitude",
      // Select the matching value for this normal or fallback state.
      b: AS.baro ? f(AS.baro) + " m (baro)" : f(AS.gps) + " m (GPS)",
      s:
        // Select the matching value for this normal or fallback state.
        (AS.baro ? "Barometer max " + f(AS.baro) + " m" : "No barometer data") +
        "; " +
        // Select the matching value for this normal or fallback state.
        (AS.gps ? "GPS max " + f(AS.gps) + " m" : "No GPS height"),
      st: "info",
    });
  } else NA2("Altitude");
  // Apply this branch only when the analyzer state matches this case.

  if (sp) {
    const full = spdSeries(),
      s = ds(full, 6000),
      stats = speedStats(full),
      mx = arrMax(full.v);
    sP = { name: "Ground speed (m/s)", ...s, color: "--c3" };
    tl.push({
      t: "Flight speed",
      b: mx.toFixed(1) + " m/s max",
      s: `${(mx * 3.6).toFixed(1)} km/h top speed, ${(Math.round((stats.average + Number.EPSILON) * 10) / 10).toFixed(1)} m/s time-weighted average`,
      st: "info",
    });
  } else NA2("Flight speed");
  [
    ["gps", "GPS"],
    ["mag", "Compass"],
    ["vib", "Vibration"],
    ["motors", "Motor thrust"],
    ["batt", "Power"],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([id, t]) => {
    try {
      const r = checks[id]();
      tl.push({
        t: id === "motors" && r.title ? r.title : t,
        b: {
          ok: "Good",
          warn: "Watch",
          bad: "Problem",
          info: "Recorded",
          na: "No data",
        }[r.v],
        // Select the matching value for this normal or fallback state.
        s: r.v === "na" ? "This log has no matching data." : r.saw[0] || r.say,
        st: r.v,
      });
    } catch (e) {}
  });
  const vg = G(/^BAT\.Volt$|vbatLatest|^vbat|voltage_v$/i),
    P = [
      aP,
      aP2,
      sP,
      vg && { name: "Battery voltage (V)", ...ds(vg, 6000), color: "--c2" },
    ].filter(Boolean);
  const TR0 = track();
  // Validate the geographic sample before it affects distance or map calculations.

  if (TR0 && TR0.geo)
    tl.push({
      t: "Start position",
      b: TR0.geo.la.toFixed(7) + ", " + TR0.geo.lo.toFixed(7),
      s: "Latitude, longitude of the first GPS fix, full precision",
      st: "info",
    });
  ov.innerHTML = `<div class="sum"><b>${D.name}</b></div><div class="tiles">${tl.map((x) => `<div class="tile ${x.st}"><span>${x.t}</span><b>${x.b}</b><small>${x.s}</small></div>`).join("")}</div>`;
  const TR = track();
  $("#ans").classList.remove("askgrid");
  let V = null,
    cb = null;
  // Continue only while enough samples or items are available.

  if (P.length) {
    const w = E("div", "chart"),
      cv = E("canvas");
    w.append(cv);
    cb = { w, cv };
  }
  // Apply this branch only when the analyzer state matches this case.

  if (TR) {
    V = viewer(TR);
    ov.append(V.split);
  } else
    ov.append(
      E(
        "div",
        "sum",
        '<b>3D flight path</b><p class="muted">This log has no position data (GPS or local position), so the 3D view and map can’t be drawn.</p>',
      ),
    );
  // Apply this branch only when the analyzer state matches this case.

  if (cb) {
    ov.append(E("h3", "sec", "Flight graphs"), cb.w);
    // Draw or repaint the requested chart, map, or UI view.
    ovDraw = () => {
      draw(cb.cv, P, []);
      V && V.paint();
    };
    // Select the matching value for this normal or fallback state.
  } else ovDraw = V ? V.paint : null;
  ovDraw && ovDraw();
  try {
    ribbon();
  } catch (e) {}
}
// Run this fam helper and return or update the value used by the analyzer.

const fam = () =>
  /Ardu/.test(D.fw)
    ? "ap"
    : /PX4/.test(D.fw)
      ? "px4"
      : /INAV/.test(D.fw)
        ? "inav"
        : "bf";
const EXPL = {
  mag: "The compass tells the drone where north is. Power wires carry current, and current makes a small magnetic field. If the compass reading changes when you add throttle, the drone gets confused about which way it is facing.",
  vib: "Vibration is shaking caused by props and motors. Too much shaking blurs the sensors, so the drone can think it is moving when it is not.",
  osc: "Oscillation is a fast wobble. It happens when the drone over-corrects itself, or when noise reaches the gyro.",
  motors:
    "The four motors should share the work evenly. If one works much harder than the others, something is different around that motor: prop, motor, ESC or weight balance.",
  batt: "The battery pushes current to the motors. Under load the voltage drops (sag). If it drops too low, the drone can lose power.",
  gps: "GPS gives the drone its position. More satellites and a low HDOP number mean a more trustworthy position.",
  alt: "The barometer finds height from air pressure and GPS finds it from satellites. Both should rise and fall together. If they split apart, one of them is drifting.",
  events:
    "These are warnings the flight controller wrote down by itself during the flight.",
  scan: "This looks at every recorded signal for sudden jumps that normal flying does not cause.",
  custom:
    "These are the signals you picked, shown with their ranges and how they relate to each other.",
};
const GR = {
  mag: "The top line is compass strength and the bottom line is throttle or current. If both rise and fall together, that is interference.",
  vib: "A higher line means more shaking.",
  osc: "Each point is how rough the gyro was in that second. Tall peaks are wobble bursts.",
  motors:
    "Each line is one motor. A line sitting above the others is the motor working hardest.",
  batt: "The top line is voltage and the bottom is current. A dip while current rises is normal sag; a deep dip is a weak battery.",
  gps: "Satellites should stay high and HDOP should stay low.",
  alt: "The first two lines are barometer and GPS height above the start point. The last line is the gap between them.",
  scan: "Each graph is a channel with a sudden spike near the red zone.",
  custom:
    "Each graph is one of your channels against time, with flight modes as colored bands.",
};
const PF = {
  mag: {
    ap: [
      "COMPASS_MOTCT=2|compensate the compass using motor current; then run Compass Motor Calibration so COMPASS_MOT_X/Y/Z are filled in",
      "COMPASS_USE=0|turn off the internal compass if you fly with an external one (COMPASS_USE2 or COMPASS_USE3 for the others)",
      "COMPASS_LEARN=0|stop offset learning in flight after a clean calibration",
    ],
    px4: [
      "CAL_MAG_PRIME=your external compass|use the external compass, not the one on the flight controller",
      "EKF2_MAG_TYPE=1|use the compass only for heading",
      "Recalibrate the compass (QGroundControl, Sensors)|do it outdoors, away from metal",
    ],
    inav: [
      "mag_calibration_time=30|redo compass calibration slowly, turning the drone on all sides",
      "align_mag_yaw=0, 900, 1800 or 2700|fix the compass direction if heading is off",
      "mag_hardware=NONE|last resort: fly without compass using GPS heading",
    ],
    bf: [
      "Betaflight does not use a compass in normal flight, so there is no setting to change.",
    ],
  },
  vib: {
    ap: [
      "INS_HNTCH_ENABLE=1, INS_HNTCH_MODE=1, INS_HNTCH_REF=MOT_THST_HOVER|turn on the harmonic notch; set INS_HNTCH_FREQ near your hover motor noise and INS_HNTCH_BW to half of it",
      "INS_GYRO_FILTER=40 (try 20 if still noisy)|lower the gyro low-pass filter",
      "INS_ACCEL_FILTER=10|smooth the accelerometer",
      "INS_LOG_BAT_MASK=1|log raw gyro, then use the FFT tool to find the exact noise frequency",
    ],
    px4: [
      "IMU_GYRO_CUTOFF=30 (try 20)|lower the gyro filter",
      "IMU_DGYRO_CUTOFF=20|calmer D term",
      "IMU_GYRO_DNF_EN=1|dynamic notch that follows ESC RPM (needs DShot telemetry)",
      "IMU_GYRO_NF0_FRQ=your noise Hz|manual notch at the noise peak",
    ],
    inav: [
      "dynamic_gyro_notch_enabled=ON, dynamic_gyro_notch_q=250|dynamic notch",
      "gyro_main_lpf_hz=60 (try 50)|lower the gyro filter",
      "acc_notch_hz=15, acc_notch_cutoff=1|accelerometer notch",
    ],
    bf: [
      "dyn_notch_count=3, dyn_notch_q=300, dyn_notch_min_hz=100|dynamic notch",
      "gyro_lpf1_static_hz: lower by 20 to 30%|stronger gyro filter",
      "dshot_bidir=ON, rpm_filter_harmonics=3|RPM filter (needs ESCs that send RPM)",
      "dterm_lpf1_static_hz: lower by 10 to 20%|calmer D term, cooler motors",
    ],
  },
  osc: {
    ap: [
      "ATC_RAT_RLL_P and ATC_RAT_PIT_P: lower by 20%|less aggressive correction",
      "ATC_RAT_RLL_D and ATC_RAT_PIT_D: lower by 20%|less noise feeding the motors",
      "AUTOTUNE_AXES=7, then fly AutoTune|let the autopilot find good gains",
    ],
    px4: [
      "MC_ROLLRATE_P and MC_PITCHRATE_P: lower by 20%|less aggressive",
      "MC_ROLLRATE_D and MC_PITCHRATE_D: lower by 20%|less noise",
      "MC_AT_EN=1, then run autotune|automatic tuning",
    ],
    inav: [
      "mc_p_roll and mc_p_pitch: lower by 15 to 20%|less aggressive",
      "mc_d_roll and mc_d_pitch: lower by 15 to 20%|calmer D term",
      "Use the AUTOTUNE flight mode|automatic tuning",
    ],
    bf: [
      "p_roll and p_pitch: lower by 10 to 15%|less aggressive",
      "d_roll and d_pitch (or d_min): lower by 10 to 15%|less noise",
      "tpa_rate=65, tpa_breakpoint=1350|reduce gains at high throttle where wobble often starts",
    ],
  },
  motors: {
    ap: [
      "MOT_SPIN_MIN=0.15, MOT_SPIN_ARM=0.10|raise idle so no motor stalls",
      "MOT_THST_EXPO=0.65|thrust curve; check the right value for your motor and prop",
      "MOT_PWM_TYPE=6|DShot600, no ESC calibration needed (if your ESCs support it)",
      "MOT_BAT_VOLT_MAX=4.2 × cells, MOT_BAT_VOLT_MIN=3.3 × cells|battery voltage compensation",
    ],
    px4: [
      "THR_MDL_FAC=0.3|straightens the motor thrust curve (0 to 1)",
      "MPC_THR_HOVER=your real hover throttle|correct hover value",
      "DSHOT_CONFIG=600|digital signal instead of PWM",
    ],
    inav: [
      "throttle_idle=10|idle throttle in percent",
      "motor_pwm_protocol=DSHOT300|digital signal",
    ],
    bf: [
      "dshot_idle_value=550|raise idle (5.5%) if a motor stalls or desyncs",
      "motor_output_limit=100|do not limit motor power",
      "dshot_bidir=ON|RPM feedback, better motor control",
      "motor_poles=14|correct for most 5 inch motors; wrong value breaks the RPM filter",
    ],
  },
  batt: {
    ap: [
      "BATT_LOW_VOLT=3.5 × cells, BATT_CRT_VOLT=3.3 × cells|warn in time",
      "BATT_FS_LOW_ACT=2, BATT_FS_CRT_ACT=1|return home on low, land on critical",
      "BATT_ARM_VOLT=3.7 × cells|refuse to arm on a weak pack",
      "BATT_CAPACITY=your mAh|correct remaining percentage",
    ],
    px4: [
      "BAT1_N_CELLS=your cell count",
      "BAT_LOW_THR=0.20, BAT_CRIT_THR=0.10, BAT_EMERGEN_THR=0.05|warning levels",
      "COM_LOW_BAT_ACT=3|return at critical, land at emergency",
    ],
    inav: [
      "vbat_min_cell_voltage=330, vbat_warning_cell_voltage=350|values are in 0.01 V",
      "vbat_scale|calibrate against a multimeter",
      "battery_capacity and battery_capacity_warning|set for your pack",
    ],
    bf: [
      "vbat_min_cell_voltage=330, vbat_warning_cell_voltage=350|values are in 0.01 V",
      "vbat_sag_compensation=100|keeps power steady while voltage sags",
      "vbat_scale|calibrate against a multimeter",
    ],
  },
  gps: {
    ap: [
      "GPS_GNSS_MODE|enable several satellite systems (GPS, Galileo, BeiDou) on a u-blox GPS",
      "AHRS_GPS_MINSATS=6|minimum satellites to trust GPS",
    ],
    px4: [
      "EKF2_REQ_NSATS=6, EKF2_REQ_HDOP=2.0|require a decent GPS fix",
      "GPS_UBX_DYNMODEL=6|airborne dynamics model for u-blox",
    ],
    inav: [
      "gps_min_sats=6|minimum satellites to arm",
      "gps_ublox_use_galileo=ON|more satellites",
      "gps_sbas_mode=AUTO",
    ],
    bf: [
      "gps_ublox_use_galileo=ON|more satellites",
      "gps_rescue_min_sats=8|GPS Rescue needs enough satellites",
      "gps_rescue_sanity_checks=RESCUE_SANITY_ON|abort a bad rescue",
    ],
  },
  alt: {
    ap: [
      "EK3_SRC1_POSZ=1|1 trusts the barometer, 3 trusts GPS height; pick the healthier one",
      "BARO_PRIMARY=0 or 1|choose the better barometer if you have two",
    ],
    px4: [
      "EKF2_HGT_REF=0|0 uses the barometer, 1 uses GPS height",
      "EKF2_BARO_NOISE=3.5|raise if the baro is noisy",
      "EKF2_GPS_P_NOISE=0.5|raise if GPS height jumps",
    ],
    inav: [
      "inav_w_z_baro_p=0.35|how much to trust the barometer",
      "inav_w_z_gps_p=0.2|how much to trust GPS height",
    ],
    bf: [
      "gps_rescue_altitude_mode=MAX_ALT, gps_rescue_initial_alt=30|altitude only matters for GPS Rescue",
    ],
  },
};
const ALTB = [
    [/^BARO\.Alt$|^CTUN\.BAlt$|vehicle_air_data\.baro_alt_meter$/, 1],
    [/^baroalt/i, 0.01],
  ],
  ALTG = [
    [/^GPS\.Alt$/, 1],
    [/vehicle_gps_position\.alt$/, 0.001],
    [/^GPS_altitude/i, 1],
  ],
  POSG = [
    [/^GPS\.Lat$/, /^GPS\.Lng$/],
    [/vehicle_gps_position\.lat$/, /vehicle_gps_position\.lon$/],
    [/^GPS_coord\[0\]/, /^GPS_coord\[1\]/],
  ];
// Run this altSrc helper and return or update the value used by the analyzer.

function altSrc() {
  // Run this f helper and return or update the value used by the analyzer.
  const f = (l) => {
    const a = pickS(l);
    // Skip missing or invalid values so they do not distort the analysis.

    if (!a) return null;
    const s = ds(a.s, 6000),
      v = s.v.map((x) => x * a.sc),
      b = med(v.slice(0, Math.max(5, (v.length / 50) | 0)));
    return { t: s.t, v: v.map((x) => x - b) };
  };
  return { baro: f(ALTB), gps: f(ALTG) };
}
checks.alt = () => {
  const ti = "Altitude: barometer vs GPS",
    A = altSrc();
  // Validate the geographic sample before it affects distance or map calculations.

  if (!A.baro && !A.gps) return NA(ti, "no altitude data found.");
  // Validate the geographic sample before it affects distance or map calculations.

  if (!A.baro || !A.gps) {
    const o = A.baro || A.gps;
    return T(
      "info",
      0,
      ti,
      // Select the matching value for this normal or fallback state.
      `Only ${A.baro ? "barometer" : "GPS"} height is in this log, so I can’t compare the two.`,
      [`Max height above start: ${arrMax(o.v).toFixed(0)} m.`],
      [],
      [
        {
          // Select the matching value for this normal or fallback state.
          name: (A.baro ? "Barometer" : "GPS") + " height (m)",
          ...o,
          color: "--c1",
        },
      ],
    );
  }
  const g = align(A.baro, A.gps),
    d = A.baro.v.map((x, i) => x - g.v[i]),
    mx = Math.max(...d.map(Math.abs)),
    q = Math.max(3, (d.length / 5) | 0),
    dr = Math.abs(mean(d.slice(-q)) - mean(d.slice(0, q))),
    bad = mx > 8 || dr > 6,
    warn = mx > 4 || dr > 3;
  return T(
    // Select the matching value for this normal or fallback state.
    bad ? "bad" : warn ? "warn" : "ok",
    75,
    ti,
    bad
      ? "Yes, the barometer and GPS disagree a lot. One of them is drifting, so the drone may climb or sink by itself in Loiter or Altitude Hold."
      : warn
        ? "The two heights differ a little. Keep an eye on it."
        : "No. Barometer and GPS height agree.",
    [
      `Biggest gap between them: ${mx.toFixed(1)} m (under 4 m is normal, GPS height is naturally off by a few meters).`,
      `Gap at the end compared with the start: ${dr.toFixed(1)} m.`,
    ],
    bad || warn
      ? [
          "Cover the barometer with a small piece of foam so wind and prop wash do not hit it, and keep it out of direct light.",
          "Do not seal it completely; it needs a tiny air vent.",
          "Wait for a good GPS lock before arming; vertical GPS error is bigger than horizontal.",
          "Sudden jumps in the barometer line point to prop wash or a damaged sensor.",
        ]
      : [],
    [
      { name: "Barometer height (m)", ...A.baro, color: "--c1" },
      { name: "GPS height (m)", ...g, color: "--c2" },
      { name: "Barometer minus GPS (m)", t: A.baro.t, v: d, color: "--c3" },
    ],
    regs(A.baro.t, d.map(Math.abs), 4),
  );
};
// Run this track helper and return or update the value used by the analyzer.

function track(mx = 1500) {
  let t, N, Ea, G0;

  for (const [a, b] of POSG) {
    const ka = K(a),
      kb = K(b);
    // Apply this branch only when the analyzer state matches this case.

    if (!ka || !kb) continue;
    const A = ds(D.S[ka], mx),
      B = align(A, ds(D.S[kb], mx));
    let x = A.v,
      y = B.v;
    // Apply this branch only when the analyzer state matches this case.

    if (Math.abs(med(x)) > 1000) {
      x = x.map((v) => v / 1e7);
      y = y.map((v) => v / 1e7);
    }
    const ix = x
      .map((v, i) => i)
      .filter(
        (i) =>
          Math.abs(x[i]) > 0.001 &&
          Math.abs(x[i]) <= 90 &&
          Math.abs(y[i]) > 0.001 &&
          Math.abs(y[i]) <= 180,
      );
    // Stop or fall back when the required data is empty.

    if (ix.length < 10) continue;
    const la = x[ix[0]],
      lo = y[ix[0]],
      k = 111320;
    t = ix.map((i) => A.t[i]);
    N = ix.map((i) => (x[i] - la) * k);
    Ea = ix.map((i) => (y[i] - lo) * k * Math.cos((la * Math.PI) / 180));
    G0 = { la, lo };
    break;
  }
  // Apply this branch only when the analyzer state matches this case.

  if (!t) {
    const kx = K(/vehicle_local_position\.x$/),
      ky = K(/vehicle_local_position\.y$/);
    // Skip missing or invalid values so they do not distort the analysis.

    if (!kx || !ky) return null;
    const A = ds(D.S[kx], mx),
      B = align(A, ds(D.S[ky], mx));
    t = A.t;
    N = A.v;
    Ea = B.v;
  }
  const armedAt = armingTime();
  if (armedAt != null) {
    const first = bs(t, armedAt);
    if (first >= t.length) return null;
    const north0 = N[first],
      east0 = Ea[first];
    t = t.slice(first);
    N = N.slice(first).map((value) => value - north0);
    Ea = Ea.slice(first).map((value) => value - east0);
    if (G0) {
      G0 = {
        la: G0.la + north0 / 111320,
        lo:
          G0.lo +
          east0 / (111320 * Math.cos((G0.la * Math.PI) / 180)),
      };
    }
  }
  const AS = altSrc(),
    h = AS.baro || AS.gps;
  // Select the matching value for this normal or fallback state.
  return {
    t,
    e: Ea,
    n: N,
    u: h ? align({ t }, h).v : t.map(() => 0),
    geo: G0,
    startTime: armedAt != null ? armedAt : t[0],
  };
}
// Prepare, send, or update local AI assistant information.

function terrain(oc) {
  const n = 96,
    t = document.createElement("canvas");
  t.width = t.height = n;
  const g = t.getContext("2d"),
    im = g.createImageData(n, n),
    // Run this r helper and return or update the value used by the analyzer.
    r = (i, j) => {
      const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
      return x - Math.floor(x);
    },
    // Run this s helper and return or update the value used by the analyzer.
    s = (a) => a * a * (3 - 2 * a),
    // Run this vn helper and return or update the value used by the analyzer.
    vn = (x, y) => {
      const i = Math.floor(x),
        j = Math.floor(y),
        fx = s(x - i),
        fy = s(y - j),
        a = r(i, j),
        b = r(i + 1, j),
        c = r(i, j + 1),
        d = r(i + 1, j + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    },
    // Run this mc helper and return or update the value used by the analyzer.
    mc = (a, b, u) => a.map((v, k) => v + (b[k] - v) * u);

  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let v = 0,
        am = 0.5,
        f = 2.5;

      for (let k = 0; k < 4; k++) {
        v += am * vn((x / n) * f + k * 7.3, (y / n) * f + k * 3.1);
        am /= 2;
        f *= 2;
      }
      const u = Math.min(1, v / 0.9),
        col =
          u < 0.5
            ? mc([40, 66, 38], [88, 120, 56], u * 2)
            : mc([88, 120, 56], [150, 138, 92], (u - 0.5) * 2),
        o = (y * n + x) * 4;
      im.data[o] = col[0];
      im.data[o + 1] = col[1];
      im.data[o + 2] = col[2];
      im.data[o + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  const og = oc.getContext("2d");
  og.imageSmoothingEnabled = true;
  og.drawImage(t, 0, 0, oc.width, oc.height);
}
// Run this drone3d helper and return or update the value used by the analyzer.

function drone3d(g, pr, dep, ex, ce, cn, uc, La, yd, rl, pt, ph, propsIn) {
  const cr = Math.cos(rl),
    sr = Math.sin(rl),
    cp = Math.cos(pt),
    sp = Math.sin(pt),
    cy = Math.cos(yd),
    sy = Math.sin(yd),
    // Run this W helper and return or update the value used by the analyzer.
    W = (x, y, z) => {
      x *= La;
      y *= La;
      z *= La;
      const y1 = y * cr + z * sr,
        z1 = -y * sr + z * cr,
        x2 = x * cp - z1 * sp,
        z2 = x * sp + z1 * cp;
      return [ce + x2 * sy + y1 * cy, cn + x2 * cy - y1 * sy, uc + z2 / ex];
    },
    // Run this P2 helper and return or update the value used by the analyzer.
    P2 = (x, y, z) => {
      const w = W(x, y, z);
      return { s: pr(...w), d: dep(...w) };
    },
    L = [],
    // Run this poly helper and return or update the value used by the analyzer.
    poly = (pts, fill, stroke, lw) => {
      const q = pts.map((p) => P2(...p)),
        d = q.reduce((a, b) => a + b.d, 0) / q.length;
      L.push([
        d,
        () => {
          g.beginPath();
          // Run this callback for each matching item and update the current result or UI.
          // Select the matching value for this normal or fallback state.
          q.forEach((p, i) => (i ? g.lineTo(...p.s) : g.moveTo(...p.s)));
          g.closePath();
          // Apply this branch only when the analyzer state matches this case.

          if (fill) {
            g.fillStyle = fill;
            g.fill();
          }
          // Apply this branch only when the analyzer state matches this case.

          if (stroke) {
            g.strokeStyle = stroke;
            g.lineWidth = lw || 1;
            g.lineJoin = "round";
            g.stroke();
          }
        },
      ]);
    },
    // Run this line helper and return or update the value used by the analyzer.
    line = (a, b, col, w) => {
      const p = P2(...a),
        q = P2(...b);
      L.push([
        (p.d + q.d) / 2,
        () => {
          g.strokeStyle = col;
          g.lineWidth = w;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(...p.s);
          g.lineTo(...q.s);
          g.stroke();
        },
      ]);
    };
  const shadowRadius = 1.1;
  g.fillStyle = "rgba(0,0,0,.38)";
  g.beginPath();

  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 6.283,
      p = pr(
        ce + La * shadowRadius * Math.cos(a),
        cn + La * shadowRadius * Math.sin(a),
        0,
      );
    // Select the matching value for this normal or fallback state.
    i ? g.lineTo(...p) : g.moveTo(...p);
  }
  g.fill();
  [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([a, b]) =>
    line([0.3 * a, 0.22 * b, -0.05], [0.42 * a, 0.34 * b, -0.32], "#9aa7c4", 2),
  );
  // Run this callback for each matching item and update the current result or UI.
  [1, -1].forEach((b) =>
    line([-0.55, 0.34 * b, -0.32], [0.55, 0.34 * b, -0.32], "#c4cee6", 2.5),
  );
  const tips = [
    [0.74, 0.74, 1],
    [0.74, -0.74, 1],
    [-0.74, 0.74, 0],
    [-0.74, -0.74, 0],
  ];
  const fallbackSpinDirections = propsIn ? [-1, 1, 1, -1] : [1, -1, -1, 1];
  // Run this callback for each matching item and update the current result or UI.
  tips.forEach(([x, y, f]) =>
    // Select the matching value for this normal or fallback state.
    line([0, 0, 0.02], [x, y, 0.02], f ? "#ff5a5f" : "#e3e9f7", 5),
  );
  const hx = 0.36,
    hy = 0.26,
    hz = 0.11,
    V = [
      [hx, hy, hz],
      [hx, -hy, hz],
      [-hx, -hy, hz],
      [-hx, hy, hz],
      [hx, hy, -hz],
      [hx, -hy, -hz],
      [-hx, -hy, -hz],
      [-hx, hy, -hz],
    ];
  [
    [[0, 1, 2, 3], "#46567a"],
    [[4, 5, 6, 7], "#1b2335"],
    [[0, 1, 5, 4], "#ff5a5f"],
    [[3, 2, 6, 7], "#2a3452"],
    [[0, 3, 7, 4], "#334162"],
    [[1, 2, 6, 5], "#334162"],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([f, col]) =>
    poly(
      f.map((i) => V[i]),
      col,
      "rgba(255,255,255,.28)",
      1,
    ),
  );
  // Run this callback for each matching item and update the current result or UI.
  tips.forEach(([x, y], k) => {
    // Select the matching value for this normal or fallback state.
    const dir = fallbackSpinDirections[k],
      pz = 0.16,
      R = 0.58;
    poly(
      Array.from({ length: 14 }, (_, i) => [
        x + 0.12 * Math.cos((i / 14) * 6.283),
        y + 0.12 * Math.sin((i / 14) * 6.283),
        0.08,
      ]),
      "#1d2434",
      "#8da0c8",
      1,
    );
    poly(
      Array.from({ length: 22 }, (_, i) => [
        x + R * Math.cos((i / 22) * 6.283),
        y + R * Math.sin((i / 22) * 6.283),
        pz,
      ]),
      "rgba(190,215,255,.16)",
      "rgba(255,255,255,.35)",
      1,
    );
    // Run this callback for each matching item and update the current result or UI.
    [0, 1.571].forEach((o, j) => {
      const a = ph * dir + k + o;
      line(
        [x + R * Math.cos(a), y + R * Math.sin(a), pz],
        [x - R * Math.cos(a), y - R * Math.sin(a), pz],
        // Select the matching value for this normal or fallback state.
        j ? "rgba(255,255,255,.55)" : "rgba(255,255,255,.9)",
        // Select the matching value for this normal or fallback state.
        j ? 2 : 2.5,
      );
    });
  });
  line([0.36, 0, 0.12], [1.3, 0, 0.12], "#5eead4", 2.5);
  poly(
    [
      [1.5, 0, 0.12],
      [1.18, 0.15, 0.12],
      [1.18, -0.15, 0.12],
    ],
    "#5eead4",
  );
  // Run this callback for each matching item and update the current result or UI.
  L.sort((a, b) => a[0] - b[0]).forEach((o) => o[1]());
}
const PV = [
  {
    nm: "Esri satellite",
    max: 17,
    u: (z, x, y) =>
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  },
  {
    nm: "Google satellite",
    max: 18,
    u: (z, x, y) => `https://mt1.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`,
  },
  {
    nm: "OpenStreetMap street map",
    max: 18,
    u: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  },
];
// Run this view3d helper and return or update the value used by the analyzer.

function view3d(P) {
  const el = E("div", "sum"),
    cv = E("canvas"),
    sl = E("input"),
    inf = E("p", "muted"),
    bar = E("div", "row"),
    mw = E("div", "mapw"),
    scene = E("div", "mapScene");
  el.innerHTML =
    '<b>Satellite 3D view</b> <span class="muted"><b>Follow drone:</b> the map tracks the drone; drag to orbit while it keeps its real heading. Turn it off to keep the map still and drag to pan. Hold Shift or right-drag to rotate. Scroll or +/− to zoom.</span>';
  // Run this ck helper and return or update the value used by the analyzer.
  const ck = (txt) => {
      const l = E("label", "ck"),
        i = E("input");
      i.type = "checkbox";
      l.append(i, E("span", null, txt));
      return [l, i];
    },
    [fl, fc] = ck("Follow drone"),
    [lb, ch] = ck("Stretch height ×3"),
    ms = E("select"),
    propLayout = E("select"),
    propLayoutLabel = E("label", "ck"),
    fullBtn = E("button", null, "Fullscreen map");
  fullBtn.type = "button";
  fullBtn.title = "View the map fullscreen";
  fullBtn.setAttribute("aria-label", "View the map fullscreen");
  const syncFullscreenLabel = () => {
    const active = document.fullscreenElement === mw,
      label = active ? "Exit fullscreen" : "Fullscreen map";
    fullBtn.textContent = label;
    fullBtn.title = active ? "Exit map fullscreen" : "View the map fullscreen";
    fullBtn.setAttribute("aria-label", fullBtn.title);
  };
  mw.addEventListener("fullscreenchange", () => {
    syncFullscreenLabel();
    requestAnimationFrame(paint);
  });
  fullBtn.onclick = async () => {
    try {
      if (document.fullscreenElement === mw) await document.exitFullscreen();
      else await mw.requestFullscreen();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      $("#msg").textContent = "Could not change map fullscreen: " + message;
      console.error("Could not change map fullscreen", e);
    }
  };
  fc.checked = false;
  [
    ["Satellite (Esri)", 0],
    ["Satellite (Google)", 1],
    ["Street map", 2],
    ["Offline terrain", 3],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([a, b]) => {
    const o = E("option", null, a);
    o.value = b;
    ms.append(o);
  });
  propLayout.className = "mapPropLayout";
  propLayout.setAttribute("aria-label", "Propeller rotation layout");
  propLayout.title =
    "Choose the actual layout. CW/CCW is viewed from above; firmware type alone does not determine motor direction.";
  [
    ["Props out (CW: front-right/rear-left)", "out"],
    ["Props in (CW: front-left/rear-right)", "in"],
  ].forEach(([label, value]) => {
    const option = E("option", null, label);
    option.value = value;
    propLayout.append(option);
  });
  propLayout.value = "out";
  propLayoutLabel.append(E("span", null, "Prop layout"), propLayout);
  sl.type = "range";
  sl.min = 0;
  sl.max = P.t.length - 1;
  sl.value = 0;
  sl.style.display = "none";
  const dl = E("label", "ck"),
    dz = E("input");
  dz.type = "range";
  dz.min = 0.03;
  dz.max = 2;
  dz.step = 0.01;
  dz.value = 1;
  dz.style.width = "110px";
  dl.append(E("span", null, "Drone size"), dz);
  bar.append(sl, fl, lb, dl, propLayoutLabel, ms);
  // Run this clamp helper and return or update the value used by the analyzer.
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    // Run this mn helper and return or update the value used by the analyzer.
    // Select the matching value for this normal or fallback state.
    mn = (a) => a.reduce((x, y) => (x < y ? x : y)),
    // Run this mx helper and return or update the value used by the analyzer.
    // Select the matching value for this normal or fallback state.
    mx = (a) => a.reduce((x, y) => (x > y ? x : y)),
    // Run this md helper and return or update the value used by the analyzer.
    md = (t) => (D.modeSegs || []).find((m) => t >= m.t0 && t <= m.t1),
    // Run this at helper and return or update the value used by the analyzer.
    // Choose the empty-data result or fallback for the current view.
    at = (s, t) => (s ? s.v[Math.min(s.t.length - 1, bs(s.t, t))] : null),
    aR = G(/^ATT\.Roll$/),
    aP = G(/^ATT\.Pitch$/),
    aY = G(/^ATT\.Yaw$/),
    // Run this dg helper and return or update the value used by the analyzer.
    // Select the matching value for this normal or fallback state.
    dg = (x) => (Math.abs(x) > 400 ? x / 10 : x);
  let lh = null;
  // Measure and return position or distance details from the flight path.
  const pathHead = (i) => {
    const a = Math.max(0, i - 8),
      b = Math.min(P.t.length - 1, i + 8),
      de = P.e[b] - P.e[a],
      dn = P.n[b] - P.n[a];
    // Apply this branch only when the analyzer state matches this case.

    if (Math.hypot(de, dn) > 1) lh = Math.atan2(de, dn);
    return lh;
  };
  const ec = (mn(P.e) + mx(P.e)) / 2,
    nc = (mn(P.n) + mx(P.n)) / 2;
  let dsz = 1,
    yaw = 0.8,
    pit = 0.6,
    zm = 1.12,
    follow = false,
    pcx = ec,
    pcn = nc,
    dr = null,
    lsc = 1,
    tex = null,
    gen = 0,
    src = "",
    auto = !!P.geo,
    tagOffX = null,
    tagOffY = null,
    tagBox = null,
    dragTag = null,
    lastXY = [0, 0];

  for (let i = 0; i < P.t.length; i += Math.max(1, P.t.length >> 6))
    // Skip missing or invalid values so they do not distort the analysis.

    if (pathHead(i) != null) {
      yaw = lh;
      break;
    }
  // Select the matching value for this normal or fallback state.
  const la0 = P.geo ? P.geo.la : 0,
    // Select the matching value for this normal or fallback state.
    lo0 = P.geo ? P.geo.lo : 0,
    kk = 111320 * Math.cos((la0 * Math.PI) / 180),
    R0 = Math.max(mx(P.e) - mn(P.e), mx(P.n) - mn(P.n), 120) * 2.4,
    ASv = altSrc(),
    bAv = ASv.baro && ds(ASv.baro, 3000),
    gAv = ASv.gps && ds(ASv.gps, 3000),
    rawGAlt = G(/^GPS\.Alt$|altitude_msl|GPS_altitude/i),
    sp0v = spdSeries(),
    spAv = sp0v && ds(sp0v, 3000);
  // Run this setup helper and return or update the value used by the analyzer.

  function setup(p) {
    const my = ++gen;
    ms.value = p;
    curP = p;
    dt = null;
    dpend = null;
    dBad.clear();
    clearTimeout(dtm);
    // Run this mpp helper and return or update the value used by the analyzer.
    const mpp = (z) => (156543.03 * Math.cos((la0 * Math.PI) / 180)) / 2 ** z;
    // Select the matching value for this normal or fallback state.
    let z = p < 3 ? PV[p].max : 18;

    while (z > 3 && (2 * R0) / mpp(z) > 2560) z--;
    const x0 = Math.floor(mxp(lo0 + (ec - R0) / kk, z) / 256),
      x1 = Math.floor(mxp(lo0 + (ec + R0) / kk, z) / 256),
      y0 = Math.floor(myp(la0 + (nc + R0) / 111320, z) / 256),
      y1 = Math.floor(myp(la0 + (nc - R0) / 111320, z) / 256),
      oc = document.createElement("canvas");
    oc.width = (x1 - x0 + 1) * 256;
    oc.height = (y1 - y0 + 1) * 256;
    terrain(oc);
    const t = {
      cv: oc,
      n: 0,
      fail: 0,
      // Select the matching value for this normal or fallback state.
      tot: p < 3 ? (x1 - x0 + 1) * (y1 - y0 + 1) : 0,
      z,
      ox: x0 * 256,
      oy: y0 * 256,
    };
    tex = t;
    src =
      // Select the matching value for this normal or fallback state.
      p < 3 ? PV[p].nm : "offline terrain (always available, not real imagery)";
    // Apply this branch only when the analyzer state matches this case.

    if (p < 3) {
      const og = oc.getContext("2d");

      for (let a = x0; a <= x1; a++)
        for (let b = y0; b <= y1; b++) {
          const im = new Image();
          im.onload = () => {
            // Apply this branch only when the analyzer state matches this case.

            if (my !== gen) return;
            og.drawImage(im, (a - x0) * 256, (b - y0) * 256);
            t.n++;
            api.paint();
          };
          im.onerror = () => {
            // Apply this branch only when the analyzer state matches this case.

            if (my !== gen) return;
            t.fail++;
            // Handle this AI or Ollama state without changing the chat flow.

            if (t.fail >= t.tot && !t.n && auto) setup(p + 1);
            // Handle this AI or Ollama state without changing the chat flow.
            else api.paint();
          };
          im.src = PV[p].u(z, a, b);
        }
    }
    api.paint && api.paint();
  }
  // Run this gnd helper and return or update the value used by the analyzer.

  function gnd(g, pr) {
    const { z, ox, oy } = tex,
      N = 14,
      q = [];

    for (let a = 0; a <= N; a++) {
      q[a] = [];

      for (let b = 0; b <= N; b++) {
        const e = ec - R0 + (2 * R0 * a) / N,
          n = nc - R0 + (2 * R0 * b) / N;
        q[a][b] = {
          s: pr(e, n, 0),
          u: mxp(lo0 + e / kk, z) - ox,
          v: myp(la0 + n / 111320, z) - oy,
        };
      }
    }

    for (let a = 0; a < N; a++)
      for (let b = 0; b < N; b++) {
        drawTri(g, tex.cv, q[a][b], q[a + 1][b], q[a + 1][b + 1]);
        drawTri(g, tex.cv, q[a][b], q[a + 1][b + 1], q[a][b + 1]);
      }
  }
  let curP = 0,
    dt = null,
    dpend = null,
    dtm = 0,
    dgen2 = 0,
    Tt = null,
    rq = 0;
  const dBad = new Set(),
    DMAX = [19, 20, 19],
    // Run this reqP helper and return or update the value used by the analyzer.
    reqP = () => {
      // Apply this branch only when the analyzer state matches this case.

      if (rq) return;
      rq = requestAnimationFrame(() => {
        rq = 0;
        api.paint();
      });
    };
  // Run this pf helper and return or update the value used by the analyzer.
  const pf = (a, t) => {
    const k = bs(P.t, t);
    // Apply this branch only when the analyzer state matches this case.

    if (k <= 0) return a[0];
    // Continue only while enough samples or items are available.

    if (k >= a.length) return a[a.length - 1];
    const t0 = P.t[k - 1],
      t1 = P.t[k],
      // Select the matching value for this normal or fallback state.
      u = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    return a[k - 1] + (a[k] - a[k - 1]) * u;
  };
  // Prepare, send, or update local AI assistant information.
  const ai = (s, t, w) => {
    // Skip missing or invalid values so they do not distort the analysis.

    if (!s) return null;
    const k = bs(s.t, t);
    // Apply this branch only when the analyzer state matches this case.

    if (k <= 0) return s.v[0];
    // Continue only while enough samples or items are available.

    if (k >= s.t.length) return s.v[s.t.length - 1];
    const t0 = s.t[k - 1],
      t1 = s.t[k],
      // Select the matching value for this normal or fallback state.
      u = t1 > t0 ? (t - t0) / (t1 - t0) : 0,
      x = s.v[k - 1];
    let y = s.v[k];
    // Apply this branch only when the analyzer state matches this case.

    if (w) {
      let d = y - x;
      d -= Math.round(d / 360) * 360;
      y = x + d;
    }
    return x + (y - x) * u;
  };
  const nm0 = [...new Set((D.modeSegs || []).map((m) => m.n))],
    mi = P.t.map((t) => {
      const m = md(t);
      // Select the matching value for this normal or fallback state.
      return m ? nm0.indexOf(m.n) : -1;
    });
  const TC = new Map(),
    // Run this tileImg helper and return or update the value used by the analyzer.
    tileImg = (u, cb) => {
      let o = TC.get(u);
      // Apply this branch only when the analyzer state matches this case.

      if (o) {
        // Select the matching value for this normal or fallback state.
        o.ok ? cb(o.im) : o.cbs.push(cb);
        return;
      }
      const im = new Image();
      o = { im, ok: 0, cbs: [cb] };
      TC.set(u, o);
      // Run the user interaction only for the matching input event.

      if (TC.size > 700) TC.delete(TC.keys().next().value);
      im.onload = () => {
        o.ok = 1;
        const l = o.cbs;
        o.cbs = [];
        // Run this callback for each matching item and update the current result or UI.
        l.forEach((f) => f(im));
      };
      im.onerror = () => {
        const l = o.cbs;
        o.cbs = [];
        TC.delete(u);
        // Run this callback for each matching item and update the current result or UI.
        l.forEach((f) => f(null));
      };
      im.src = u;
    };
  /* ground is flat, so each picture is drawn with a few fast transforms instead of hundreds of clipped triangles */
  // Run this gndF helper and return or update the value used by the analyzer.

  function gndF(g, pr, t, eC, nC, Rr, N) {
    const { z, ox, oy, cv: im } = t;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";

    for (let a = 0; a < N; a++)
      for (let b = 0; b < N; b++) {
        // Select the matching value for this normal or fallback state.
        const pad = N > 1 ? 0.012 : 0,
          e0 = eC - Rr + (2 * Rr * (a - pad)) / N,
          e1 = eC - Rr + (2 * Rr * (a + 1 + pad)) / N,
          n0 = nC - Rr + (2 * Rr * (b - pad)) / N,
          n1 = nC - Rr + (2 * Rr * (b + 1 + pad)) / N,
          u0 = mxp(lo0 + e0 / kk, z) - ox,
          u1 = mxp(lo0 + e1 / kk, z) - ox,
          v1 = myp(la0 + n0 / 111320, z) - oy,
          v0 = myp(la0 + n1 / 111320, z) - oy,
          sw = u1 - u0,
          sh = v1 - v0;
        // Apply this branch only when the analyzer state matches this case.

        if (!(sw > 0) || !(sh > 0)) continue;
        const A = pr(e0, n1, 0),
          B = pr(e1, n1, 0),
          C = pr(e0, n0, 0);
        g.save();
        g.transform(
          (B[0] - A[0]) / sw,
          (B[1] - A[1]) / sw,
          (C[0] - A[0]) / sh,
          (C[1] - A[1]) / sh,
          A[0],
          A[1],
        );
        g.drawImage(im, u0, v0, sw, sh, 0, 0, sw, sh);
        g.restore();
      }
  }
  /* sharper picture on top of the base map when you zoom in (like UAV Log Viewer) */
  // Prepare, send, or update local AI assistant information.

  function wantDetail(W, H, sc, cx, cn) {
    // Validate the geographic sample before it affects distance or map calculations.

    if (!tex || curP > 2 || !P.geo) return;
    const mppB = (2 * R0) / tex.cv.width;
    // Apply this branch only when the analyzer state matches this case.

    if (mppB * sc < 0.2) return;
    // Run this mpp helper and return or update the value used by the analyzer.
    const mpp = (z) => (156543.03 * Math.cos((la0 * Math.PI) / 180)) / 2 ** z,
      half = Math.max(W / sc, H / (sc * Math.max(0.35, Math.sin(pit)))) * 0.8,
      Rd = clamp(half * 1.35, 12, R0);
    let z = DMAX[curP];

    while (z > tex.z + 1 && (dBad.has(z) || (2 * Rd * 1.25) / mpp(z) > 2048))
      z--;
    // Apply this branch only when the analyzer state matches this case.

    if (z <= tex.z) return;
    const cur = dpend || dt;
    // Apply this branch only when the analyzer state matches this case.

    if (
      cur &&
      cur.z === z &&
      Math.hypot(cx - cur.e, cn - cur.n) < cur.R * 0.3 &&
      cur.R >= Rd * 1.05
    )
      return;
    clearTimeout(dtm);
    dtm = setTimeout(() => buildDetail(cx, cn, Rd * 1.25, z), 90);
  }
  // Prepare, send, or update local AI assistant information.

  function buildDetail(cx, cn, R, z) {
    // Apply this branch only when the analyzer state matches this case.

    if (curP > 2) return;
    const my = ++dgen2,
      x0 = Math.floor(mxp(lo0 + (cx - R) / kk, z) / 256),
      x1 = Math.floor(mxp(lo0 + (cx + R) / kk, z) / 256),
      y0 = Math.floor(myp(la0 + (cn + R) / 111320, z) / 256),
      y1 = Math.floor(myp(la0 + (cn - R) / 111320, z) / 256),
      nx = x1 - x0 + 1,
      ny = y1 - y0 + 1;
    // Apply this branch only when the analyzer state matches this case.

    if (nx * ny > 100 || nx * ny < 1) return;
    const oc = document.createElement("canvas");
    oc.width = nx * 256;
    oc.height = ny * 256;
    const og = oc.getContext("2d"),
      t = {
        cv: oc,
        z,
        ox: x0 * 256,
        oy: y0 * 256,
        e: cx,
        n: cn,
        R,
        done: 0,
        tot: nx * ny,
        ok: 0,
      },
      pv = curP;
    dpend = t;

    for (let a = x0; a <= x1; a++)
      for (let b = y0; b <= y1; b++)
        tileImg(PV[pv].u(z, a, b), (im) => {
          // Apply this branch only when the analyzer state matches this case.

          if (my !== dgen2 || pv !== curP) return;
          t.done++;
          // Apply this branch only when the analyzer state matches this case.

          if (im) {
            og.drawImage(im, (a - x0) * 256, (b - y0) * 256);
            t.ok++;
          }
          // Apply this branch only when the analyzer state matches this case.

          if (t.ok && !dt) dt = t;
          // Apply this branch only when the analyzer state matches this case.

          if (t.done >= t.tot) {
            // Skip missing or invalid values so they do not distort the analysis.

            if (dpend === t) dpend = null;
            // Apply this branch only when the analyzer state matches this case.

            if (t.ok) dt = t;
            // Apply this branch only when the analyzer state matches this case.
            else dBad.add(z);
          }
          reqP();
        });
  }
  cv.style.cssText = "touch-action:none;cursor:grab;border-radius:8px";
  cv.oncontextmenu = (e) => e.preventDefault();
  // Render the requested visual and update the current canvas display.

  function paint() {
    const fullscreen = document.fullscreenElement === mw,
      W = fullscreen
        ? Math.max(1, mw.clientWidth)
        : Math.max(300, el.clientWidth - 32),
      H = fullscreen
        ? Math.max(1, mw.clientHeight)
        : Math.round(Math.min(680, Math.max(420, W * 0.58))),
      dp = devicePixelRatio || 1,
      // Select the matching enabled or disabled UI value.
      ex = ch.checked ? 3 : 1;
    // Apply this branch only when the analyzer state matches this case.

    if (cv.width !== Math.round(W * dp) || cv.height !== Math.round(H * dp)) {
      cv.width = W * dp;
      cv.height = H * dp;
    }
    cv.style.height = H + "px";
    cv.style.width = W + "px";
    const g = cv.getContext("2d");
    g.setTransform(dp, 0, 0, dp, 0, 0);
    const st = getComputedStyle(document.documentElement),
      // Run this c helper and return or update the value used by the analyzer.
      c = (n) => st.getPropertyValue(n).trim(),
      fi = Math.min(P.t.length - 1, Math.max(0, +sl.value)),
      // Select the matching value for this normal or fallback state.
      T = Tt != null ? Tt : P.t[fi],
      pe = pf(P.e, T),
      pn = pf(P.n, T),
      pu = pf(P.u, T),
      gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#101a30");
    gr.addColorStop(1, "#080d19");
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // Select the matching value for this normal or fallback state.
    const cx = follow ? pe : pcx,
      cn = follow ? pn : pcn,
      cu = follow ? pu : 0,
      ext0 = Math.max(
        mx(P.e) - mn(P.e),
        mx(P.n) - mn(P.n),
        (mx(P.u) - mn(P.u)) * ex,
        20,
      ),
      ext = follow ? clamp(ext0, 40, 90) : ext0,
      sc = ((Math.min(W, H) * 0.84) / ext) * zm;
    lsc = sc;
    const cY = Math.cos(yaw),
      sY = Math.sin(yaw),
      cP = Math.cos(pit),
      sP = Math.sin(pit),
      // Run this pr helper and return or update the value used by the analyzer.
      pr = (e, n, u) => {
        const a = e - cx,
          b = n - cn,
          x = a * cY - b * sY,
          y = a * sY + b * cY;
        return [
          W / 2 + x * sc,
          // Select the matching value for this normal or fallback state.
          (follow ? H * 0.52 : H * 0.66) -
            ((u - cu) * ex * cP + y * sP) * sc,
        ];
      },
      // Run this dep helper and return or update the value used by the analyzer.
      dep = (e, n, u) =>
        -((e - cx) * sY + (n - cn) * cY) * cP + (u - cu) * ex * sP,
      names = [...new Set((D.modeSegs || []).map((m) => m.n))],
      // Run this col helper and return or update the value used by the analyzer.
      col = (t) => {
        const m = md(t);
        return m
          ? `hsl(${(names.indexOf(m.n) * 67) % 360} 65% 50%)`
          : c("--c1");
      };
    // Apply this branch only when the analyzer state matches this case.

    if (tex) gndF(g, pr, tex, ec, nc, R0, 2);
    // Apply this branch only when the analyzer state matches this case.

    if (dt && curP < 3) gndF(g, pr, dt, dt.e, dt.n, dt.R, 1);
    g.lineWidth = 1;
    g.strokeStyle = "rgba(255,255,255,.28)";
    const step =
        [1, 5, 10, 20, 50, 100, 200, 500, 1000, 5000].find(
          (s) => ext / s <= 8,
        ) || 10000,
      r = ext * 0.75;

    for (let e = Math.ceil((cx - r) / step) * step; e <= cx + r; e += step) {
      g.beginPath();
      g.moveTo(...pr(e, cn - r, 0));
      g.lineTo(...pr(e, cn + r, 0));
      g.stroke();
    }

    for (let n = Math.ceil((cn - r) / step) * step; n <= cn + r; n += step) {
      g.beginPath();
      g.moveTo(...pr(cx - r, n, 0));
      g.lineTo(...pr(cx + r, n, 0));
      g.stroke();
    }
    g.fillStyle = "#cfd8ee";
    g.font = "11px system-ui,sans-serif";
    g.fillText(`Grid squares: ${step} m`, 8, H - 8);
    const PAL = [
        "#00e5ff",
        "#ff8c00",
        "#ff2d95",
        "#ffe600",
        "#b300ff",
        "#00aaff",
        "#ff4d00",
        "#ffffff",
      ],
      // Run this pCol helper and return or update the value used by the analyzer.
      // Choose the empty-data result or fallback for the current view.
      pCol = (k) => (k < 0 ? "#00e5ff" : PAL[k % PAL.length]);
    const attitudeAvailable = [aR, aP, aY].every(
        (s) => s && T >= s.t[0] && T <= s.t.at(-1),
      ),
      rv = attitudeAvailable ? ai(aR, T, 0) : null,
      pv2 = attitudeAvailable ? ai(aP, T, 0) : null,
      yv = attitudeAvailable ? ai(aY, T, 1) : null;
    if (rv != null && pv2 != null && yv != null)
      drone3d(
        g,
        pr,
        dep,
        ex,
        pe,
        pn,
        pu,
        ext * 0.1 * dsz,
        (yv * Math.PI) / 180,
        (dg(rv) * Math.PI) / 180,
        (dg(pv2) * Math.PI) / 180,
        T * 40,
        propLayout.value === "in",
      );
    /* Ground shadow & dashed ground track */
    g.save();
    g.lineWidth = 1.5;
    g.strokeStyle = "rgba(3,10,20,.48)";
    g.beginPath();
    // Run this callback for each matching item and update the current result or UI.
    P.t.forEach((_, i) => {
      const [x, y] = pr(P.e[i], P.n[i], 0);
      // Select the matching value for this normal or fallback state.
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = "rgba(225,237,250,.34)";
    g.setLineDash([3, 5]);
    g.stroke();
    g.setLineDash([]);
    /* Subtle vertical altitude stems like UAV Log Viewer */
    const stp = Math.max(1, Math.floor(P.t.length / 24));
    g.lineWidth = 1;
    g.strokeStyle = "rgba(255,255,255,.13)";
    g.beginPath();

    for (let i = 0; i < P.t.length; i += stp) {
      const [gx, gy] = pr(P.e[i], P.n[i], 0),
        [ax, ay] = pr(P.e[i], P.n[i], P.u[i]);
      g.moveTo(gx, gy);
      g.lineTo(ax, ay);
    }
    g.stroke();
    g.restore();
    /* 3D flight path: dark outline casing + vivid colored core */
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = 7;
    g.strokeStyle = "rgba(4,10,22,.96)";
    g.beginPath();
    // Run this callback for each matching item and update the current result or UI.
    P.t.forEach((_, i) => {
      const [x, y] = pr(P.e[i], P.n[i], P.u[i]);
      // Select the matching value for this normal or fallback state.
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.stroke();
    g.lineWidth = 3.2;
    {
      let k0 = null,
        pp = pr(P.e[0], P.n[0], P.u[0]);

      for (let i = 1; i < P.t.length; i++) {
        const p2 = pr(P.e[i], P.n[i], P.u[i]);
        // Apply this branch only when the analyzer state matches this case.

        if (mi[i] !== k0) {
          // Skip missing or invalid values so they do not distort the analysis.

          if (k0 !== null) g.stroke();
          k0 = mi[i];
          g.strokeStyle = pCol(k0);
          g.beginPath();
          g.moveTo(pp[0], pp[1]);
        }
        g.lineTo(p2[0], p2[1]);
        pp = p2;
      }
      // Skip missing or invalid values so they do not distort the analysis.

      if (k0 !== null) g.stroke();
    }
    {
      const arrowStep = Math.max(1, Math.ceil((P.t.length - 1) / 8)),
        directionWindow = Math.max(1, Math.floor(arrowStep / 2));
      let lastArrow = null;
      for (let i = arrowStep; i < P.t.length - 1; i += arrowStep) {
        const from = pr(
            P.e[Math.max(0, i - directionWindow)],
            P.n[Math.max(0, i - directionWindow)],
            P.u[Math.max(0, i - directionWindow)],
          ),
          to = pr(
            P.e[Math.min(P.t.length - 1, i + directionWindow)],
            P.n[Math.min(P.t.length - 1, i + directionWindow)],
            P.u[Math.min(P.t.length - 1, i + directionWindow)],
          ),
          [x, y] = pr(P.e[i], P.n[i], P.u[i]);
        if (
          Math.hypot(to[0] - from[0], to[1] - from[1]) < 2 ||
          (lastArrow && Math.hypot(x - lastArrow[0], y - lastArrow[1]) < 36)
        )
          continue;
        g.save();
        g.translate(x, y);
        g.rotate(Math.atan2(to[1] - from[1], to[0] - from[0]));
        g.beginPath();
        g.moveTo(6, 0);
        g.lineTo(-4, -3.5);
        g.lineTo(-1.5, 0);
        g.lineTo(-4, 3.5);
        g.closePath();
        g.fillStyle = "#fff";
        g.strokeStyle = "rgba(5,17,32,.92)";
        g.lineWidth = 1.5;
        g.fill();
        g.stroke();
        g.restore();
        lastArrow = [x, y];
      }
    }
    // Run this dot helper and return or update the value used by the analyzer.
    const dot = (i, f, l, dx, dy) => {
      const [x, y] = pr(P.e[i], P.n[i], P.u[i]);
      g.fillStyle = f;
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 6.5, 0, 7);
      g.fill();
      g.stroke();
      g.font = "bold 11px Inter,system-ui,sans-serif";
      const tw = g.measureText(l).width + 10;
      g.fillStyle = "rgba(5,17,32,.82)";
      const bx = dx < 0 ? x + dx - tw : x + dx,
        by = y + dy;
      g.fillRect(bx, by, tw, 16);
      g.fillStyle = "#fff";
      g.fillText(l, bx + 5, by + 12);
    };
    const startPoint = pr(P.e[0], P.n[0], P.u[0]),
      endPoint = pr(
        P.e[P.t.length - 1],
        P.n[P.t.length - 1],
        P.u[P.t.length - 1],
      ),
      endpointsClose =
        Math.hypot(startPoint[0] - endPoint[0], startPoint[1] - endPoint[1]) <
        64;
    dot(0, "#22c55e", "Start", endpointsClose ? -12 : 9, -14);
    dot(
      P.t.length - 1,
      "#ef4444",
      "End",
      12,
      endpointsClose ? 8 : -14,
    );
    const ce = pe,
      cn2 = pn,
      uc = pu,
      [x0, y0] = pr(ce, cn2, 0),
      [x1, y1] = pr(ce, cn2, uc);
    g.strokeStyle = c("--warn");
    g.lineWidth = 1.5;
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    g.setLineDash([]);
    {
      lastXY = [x1, y1];
      // Select the matching value for this normal or fallback state.
      const bV = bAv ? ai(bAv, T, 0) : null,
        // Select the matching value for this normal or fallback state.
        gV = gAv ? ai(gAv, T, 0) : rawGAlt ? ai(rawGAlt, T, 0) : null,
        // Select the matching value for this normal or fallback state.
        sV = spAv ? ai(spAv, T, 0) : null;
      // Select the matching value for this normal or fallback state.
      const l1 = `Baro ${bV != null ? bV.toFixed(1) + " m" : "N/A"}  ·  GPS Alt ${gV != null ? gV.toFixed(1) + " m" : "N/A"}`;
      // Select the matching value for this normal or fallback state.
      const l2 = `Speed ${sV != null ? sV.toFixed(1) + " m/s (" + (sV * 3.6).toFixed(0) + " km/h)" : "N/A"}`;
      const l3 = P.geo
        ? `GPS ${(la0 + pn / 111320).toFixed(6)}, ${(lo0 + pe / kk).toFixed(6)}`
        : `Pos E ${pe.toFixed(1)} m, N ${pn.toFixed(1)} m`;
      const lines = [l1, l2, l3];
      g.font = "600 11px Inter,system-ui,sans-serif";
      const tw = Math.max(...lines.map((s) => g.measureText(s).width)) + 28,
        th = lines.length * 15 + 12;
      let bx, by;
      // Skip missing or invalid values so they do not distort the analysis.

      if (tagOffX != null && tagOffY != null) {
        bx = x1 + tagOffX;
        by = y1 + tagOffY;
        // Use the fallback behavior when none of the earlier cases match.
      } else {
        bx = W - tw - 14;
        by = 34;
        if (bx < 10) {
          bx = 10;
          by = H - th - 70;
        }
      }
      bx = clamp(bx, 10, Math.max(10, W - tw - 10));
      by = clamp(by, 30, Math.max(30, H - th - 64));
      tagBox = { x: bx, y: by, w: tw, h: th };
      const ax = clamp(x1, bx, bx + tw),
        ay = clamp(y1, by, by + th);
      g.strokeStyle = "rgba(77,163,255,.78)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(ax, ay);
      g.stroke();
      g.fillStyle = "rgba(5,17,32,.88)";
      // Select the matching value for this normal or fallback state.
      g.strokeStyle = dragTag ? "#f05b35" : "rgba(77,163,255,.75)";
      // Select the matching value for this normal or fallback state.
      g.lineWidth = dragTag ? 1.6 : 1;
      g.beginPath();
      // Apply this branch only when the analyzer state matches this case.

      if (g.roundRect) g.roundRect(bx, by, tw, th, 8);
      // Apply this branch only when the analyzer state matches this case.
      else g.rect(bx, by, tw, th);
      g.fill();
      g.stroke();
      g.fillStyle = "rgba(159,200,243,.65)";
      g.font = "bold 11px system-ui,sans-serif";
      g.textAlign = "right";
      g.fillText("⋮⋮", bx + tw - 6, by + 14);
      g.font = "600 11px Inter,system-ui,sans-serif";
      g.textAlign = "left";
      // Run this callback for each matching item and update the current result or UI.
      lines.forEach((s, k) => {
        // Select the matching value for this normal or fallback state.
        g.fillStyle = k === 0 ? "#5eead4" : k === 1 ? "#fbbf24" : "#dbeafe";
        g.fillText(s, bx + 9, by + 16 + k * 15);
      });
    }
    g.strokeStyle = "#fff";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(34, H - 40);
    g.lineTo(
      34 - Math.sin(yaw) * 26,
      H - 40 - Math.cos(yaw) * Math.sin(pit) * 26,
    );
    g.stroke();
    g.fillStyle = "#fff";
    g.fillText(
      "N",
      30 - Math.sin(yaw) * 34,
      H - 36 - Math.cos(yaw) * Math.sin(pit) * 34,
    );
    let lx = 8;
    // Run this callback for each matching item and update the current result or UI.
    names.forEach((n, k) => {
      g.fillStyle = "rgba(5,17,32,.72)";
      const tw = g.measureText(n).width + 22;
      g.fillRect(lx - 3, 5, tw, 16);
      g.fillStyle = pCol(k);
      g.fillRect(lx, 8, 10, 10);
      g.fillStyle = "#fff";
      g.fillText(n, lx + 14, 17);
      lx += tw + 6;
    });
    // Select the matching value for this normal or fallback state.
    inf.textContent = `Time ${fT(T)}, mode ${md(T)?.n || "unknown"}, height ${pu.toFixed(1)} m above start, ${Math.hypot(pe, pn).toFixed(1)} m from the start point.${attitudeAvailable ? "" : " Attitude is not logged at this time; drone model hidden."} Map: ${src}${tex && tex.tot && tex.n < tex.tot && tex.fail < tex.tot ? " (loading…)" : ""}.`;
    wantDetail(W, H, sc, cx, cn);
  }
  // Run this inTag helper and return or update the value used by the analyzer.
  const inTag = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (!tagBox) return false;
    const r = cv.getBoundingClientRect(),
      mx = e.clientX - r.left,
      my = e.clientY - r.top;
    return (
      mx >= tagBox.x &&
      mx <= tagBox.x + tagBox.w &&
      my >= tagBox.y &&
      my <= tagBox.y + tagBox.h
    );
  };
  cv.onpointerdown = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (inTag(e)) {
      dragTag = {
        x: e.clientX,
        y: e.clientY,
        ox: tagBox.x - lastXY[0],
        oy: tagBox.y - lastXY[1],
      };
      cv.setPointerCapture(e.pointerId);
      cv.style.cursor = "grabbing";
      paint();
      return;
    }
    dr = { x: e.clientX, y: e.clientY };
    cv.setPointerCapture(e.pointerId);
    cv.style.cursor = "grabbing";
  };
  cv.onpointerup = cv.onpointercancel = (e) => {
    dragTag = null;
    dr = null;
    // Select the matching value for this normal or fallback state.
    cv.style.cursor = inTag(e) ? "move" : "grab";
    paint();
  };
  cv.onpointermove = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (dragTag) {
      tagOffX = dragTag.ox + (e.clientX - dragTag.x);
      tagOffY = dragTag.oy + (e.clientY - dragTag.y);
      paint();
      return;
    }
    // Apply this branch only when the analyzer state matches this case.

    if (!dr) {
      // Select the matching value for this normal or fallback state.
      cv.style.cursor = inTag(e) ? "move" : "grab";
      return;
    }
    const dx = e.clientX - dr.x,
      dy = e.clientY - dr.y;
    dr.x = e.clientX;
    dr.y = e.clientY;
    // Run the user interaction only for the matching input event.

    if (follow || e.shiftKey || e.buttons & 2) {
      yaw += dx * 0.01;
      pit = clamp(pit + dy * 0.01, 0.08, 1.5);
      // Use the fallback behavior when none of the earlier cases match.
    } else {
      const x = dx / lsc,
        y = -dy / (Math.sin(pit) * lsc);
      pcx -= x * Math.cos(yaw) + y * Math.sin(yaw);
      pcn -= -x * Math.sin(yaw) + y * Math.cos(yaw);
    }
    paint();
  };
  let zT = 1,
    za = 0;
  // Run this animZ helper and return or update the value used by the analyzer.
  const animZ = () => {
      // Apply this branch only when the analyzer state matches this case.

      if (za) return;
      // Run this stp helper and return or update the value used by the analyzer.
      const stp = () => {
        const d = zT - zm;
        // Apply this branch only when the analyzer state matches this case.

        if (Math.abs(d) < zT * 0.003) {
          zm = zT;
          za = 0;
          paint();
          return;
        }
        zm += d * 0.28;
        paint();
        za = requestAnimationFrame(stp);
      };
      za = requestAnimationFrame(stp);
    },
    // Run this zoom helper and return or update the value used by the analyzer.
    zoom = (f) => {
      zT = clamp(zT * f, 0.05, 120);
      animZ();
    };
  cv.onwheel = (e) => {
    e.preventDefault();
    // Select the matching value for this normal or fallback state.
    zoom(e.deltaY < 0 ? 1.18 : 1 / 1.18);
  };
  cv.ondblclick = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (inTag(e)) {
      tagOffX = null;
      tagOffY = null;
      paint();
      return;
    }
    zT = zm = 1;
    pit = 0.6;
    paint();
  };
  [
    ["⟲", () => (yaw -= Math.PI / 4)],
    ["⟳", () => (yaw += Math.PI / 4)],
    [
      "Fit",
      () => {
        follow = fc.checked = false;
        pcx = ec;
        pcn = nc;
        zT = zm = 1;
      },
    ],
    ["−", () => zoom(0.65)],
    ["+", () => zoom(1.55)],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([s, f]) => {
    const b = E("button", null, s);
    b.onclick = () => {
      f();
      paint();
    };
    bar.append(b);
  });
  bar.append(fullBtn);
  fc.onchange = () => {
    if (!fc.checked) {
      pcx = P.e[+sl.value];
      pcn = P.n[+sl.value];
    }
    follow = fc.checked;
    paint();
  };
  ms.onchange = () => {
    auto = false;
    setup(+ms.value);
  };
  // Validate the geographic sample before it affects distance or map calculations.

  if (!P.geo) ms.disabled = true;
  scene.append(cv);
  mw.append(scene, bar, inf);
  el.append(mw);
  syncFullscreenLabel();
  sl.oninput = () => {
    Tt = null;
    api.paint();
  };
  ch.onchange = () => api.paint();
  dz.oninput = () => {
    dsz = +dz.value;
    api.paint();
  };
  propLayout.onchange = () => api.paint();
  const api = {
    el,
    mw,
    scene,
    map: null,
    setT: (t) => {
      Tt = t;
    },
    paint: () => {
      paint();
      api.map && api.map.upd(+sl.value);
    },
  };
  // Select the matching value for this normal or fallback state.
  setup(P.geo ? 1 : 3);
  return api;
}
// Run this fT helper and return or update the value used by the analyzer.

function fT(t) {
  t = Math.max(0, t);
  return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
}
const fModeDur = (t) =>
  t < 1 ? `${t.toFixed(2)} s` : fT(Math.round(t));
// Run this bs helper and return or update the value used by the analyzer.

const bs = (a, x) => {
  let l = 0,
    h = a.length;

  while (l < h) {
    const m = (l + h) >> 1;
    // Select the matching value for this normal or fallback state.
    a[m] < x ? (l = m + 1) : (h = m);
  }
  return l;
};
// Run this fv helper and return or update the value used by the analyzer.

const fv = (n) =>
  Math.abs(n) >= 1000
    ? n.toFixed(0)
    : Math.abs(n) >= 10
      ? n.toFixed(1)
      : n.toFixed(2);
let GLINK = true,
  GV = null,
  GVT = 0,
  grq = 0,
  gSrc = null;
// Draw or repaint the requested chart, map, or UI view.

function draw(cv, P, R) {
  // Stop this branch when the required data or view is unavailable.

  if (!D || !cv) return;
  cv._d = { P, R };
  const T =
    Math.max(
      D.dur || 0,
      // Choose the empty-data result or fallback for the current view.
      ...P.map((p) => (p.t && p.t.length ? p.t.at(-1) : 0)),
    ) || 1;
  const start = armingTime() ?? 0;
  // Apply this branch only when the analyzer state matches this case.

  if (GLINK) {
    const live = [...document.querySelectorAll("canvas")].some(
      (c) => c !== cv && c._d && c.isConnected && c._v === GV,
    );
    // Apply this branch only when the analyzer state matches this case.

    if (!GV || !live) {
      GV = [start, T];
      GVT = T;
      // Try this next state after the earlier condition does not match.
    } else if (T > GVT) {
      // Apply this branch only when the analyzer state matches this case.

      if (GV[1] >= GVT) GV[1] = T;
      GVT = T;
    }
    const span = Math.min(Math.max(0, T - start), GV[1] - GV[0]);
    GV[0] = Math.max(start, Math.min(T - span, GV[0]));
    GV[1] = GV[0] + span;
    cv._v = GV;
    cv._T = GVT;
    // Try this next state after the earlier condition does not match.
  } else if (!cv._v || cv._T !== T) {
    cv._v = [start, T];
    cv._T = T;
  }
  // Apply this branch only when the analyzer state matches this case.

  if (!cv._i) {
    cv._i = 1;
    ixInit(cv);
  }
  // Skip missing or invalid values so they do not distort the analysis.

  if (cv.parentNode && typeof boxRO !== "undefined" && !cv._ro) {
    cv._ro = 1;
    try {
      boxRO.observe(cv.parentNode);
    } catch (e) {}
  }
  paintC(cv);
}
// Run this ixInit helper and return or update the value used by the analyzer.

function ixInit(cv) {
  const L = 60,
    pts = new Map(),
    // Run this clamp helper and return or update the value used by the analyzer.
    clamp = () => {
      // Select the matching value for this normal or fallback state.
      const T = GLINK ? GVT : cv._T,
        start = armingTime() ?? 0,
        v = cv._v,
        w = Math.min(T - start, Math.max(v[1] - v[0], (T - start) / 800));
      v[0] = Math.max(start, Math.min(T - w, v[0]));
      v[1] = v[0] + w;
    },
    // Run this tAt helper and return or update the value used by the analyzer.
    tAt = (x) =>
      cv._v[0] +
      ((x - L) / Math.max(20, cv.clientWidth - L - 12)) * (cv._v[1] - cv._v[0]),
    // Run this zoom helper and return or update the value used by the analyzer.
    zoom = (f, x) => {
      const v = cv._v,
        t = tAt(x),
        w = (v[1] - v[0]) * f,
        r = (t - v[0]) / (v[1] - v[0]);
      v[0] = t - w * r;
      v[1] = v[0] + w;
      clamp();
      paintC(cv);
    };
  cv.style.touchAction = "pan-y";
  cv.onwheel = (e) => {
    const g = cv._geo;
    // Guard or update the UI only when the relevant element is ready.

    if (!g || e.offsetX < L || e.offsetX > g.W - 12) return;
    // Apply this branch only when the analyzer state matches this case.

    if (
      !Array.from({ length: g.n }).some((_, i) => {
        const y0 = g.top + i * g.ph + 18;
        return e.offsetY >= y0 && e.offsetY <= y0 + g.h;
      })
    )
      return;
    e.preventDefault();
    // Select the matching value for this normal or fallback state.
    zoom(e.deltaY < 0 ? 0.8 : 1.25, e.offsetX);
  };
  cv.onpointerdown = (e) => {
    pts.set(e.pointerId, [e.offsetX]);
    cv.setPointerCapture(e.pointerId);
  };
  cv.onpointermove = (e) => {
    cv._m = e.offsetX;
    const q = pts.get(e.pointerId);
    // Apply this branch only when the analyzer state matches this case.

    if (!q) {
      paintC(cv);
      return;
    }
    // Apply this branch only when the analyzer state matches this case.

    if (pts.size === 2) {
      const o = [...pts.entries()].find(([id]) => id !== e.pointerId)[1][0],
        d0 = Math.abs(q[0] - o),
        d1 = Math.abs(e.offsetX - o);
      // Guard or update the UI only when the relevant element is ready.

      if (d0 > 8 && d1 > 8) zoom(d0 / d1, (o + e.offsetX) / 2);
      // Use the fallback behavior when none of the earlier cases match.
    } else {
      const v = cv._v,
        dt =
          ((q[0] - e.offsetX) / Math.max(20, cv.clientWidth - L - 12)) *
          (v[1] - v[0]);
      v[0] += dt;
      v[1] += dt;
      clamp();
    }
    q[0] = e.offsetX;
    paintC(cv);
  };
  cv.onpointerup = cv.onpointercancel = (e) => pts.delete(e.pointerId);
  cv.onpointerleave = () => {
    cv._m = null;
    paintC(cv);
  };
  cv.ondblclick = () => {
    cv._v[0] = 0;
    // Select the matching value for this normal or fallback state.
    cv._v[1] = GLINK ? GVT : cv._T;
    paintC(cv);
  };
}
// Render the requested visual and update the current canvas display.

function paintC(cv) {
  paintC0(cv);
  // Apply this branch only when the analyzer state matches this case.

  if (GLINK || cv._grp) {
    gSrc = cv;
    // Apply this branch only when the analyzer state matches this case.

    if (!grq)
      grq = requestAnimationFrame(() => {
        grq = 0;
        mirrorC(gSrc);
      });
  }
}
// Run this mirrorC helper and return or update the value used by the analyzer.

function mirrorC(cv) {
  // Apply this branch only when the analyzer state matches this case.

  if (!cv || !cv._d || !cv._v) return;
  const g = GLINK
    ? [...document.querySelectorAll("canvas")].filter((c) => c._d)
    : cv._grp;
  // Stop or fall back when the required data is empty.

  if (!g || g.length < 2 || cv._b) return;
  cv._b = 1;
  try {
    const L = 60,
      W = Math.max(320, cv.parentNode.clientWidth),
      [v0, v1] = cv._v,
      t =
        cv._m != null && cv._m >= L && cv._m <= W - 12
          ? v0 + ((cv._m - L) / (W - L - 12)) * (v1 - v0)
          : null;
    // Run this callback for each matching item and update the current result or UI.
    g.forEach((o) => {
      // Guard or update the UI only when the relevant element is ready.

      if (o === cv || !o.isConnected || !o._d || !o._v || !o.offsetParent)
        return;
      // Skip missing or invalid values so they do not distort the analysis.

      if (t == null) o._m = null;
      // Use the fallback behavior when none of the earlier cases match.
      else {
        const Wo = Math.max(320, o.parentNode.clientWidth),
          [a, b] = o._v;
        o._m = L + ((t - a) / (b - a)) * (Wo - L - 12);
      }
      paintC0(o);
    });
  } finally {
    cv._b = 0;
  }
}
// Run this setGLink helper and return or update the value used by the analyzer.

function setGLink(on) {
  GLINK = on;
  // Run this callback for each matching item and update the current result or UI.
  ["#lnk", "#lnkAsk"].forEach((i) => {
    const e = document.querySelector(i);
    // Apply this branch only when the analyzer state matches this case.

    if (e) e.checked = on;
  });
  const all = [...document.querySelectorAll("canvas")].filter((c) => c._d);
  // Apply this branch only when the analyzer state matches this case.

  if (on) {
    const b = all.find((c) => c.offsetParent) || all[0];
    // Select the matching value for this normal or fallback state.
    GV = b ? [...b._v] : [0, D.dur];
    GVT = Math.max(D.dur, ...all.map((c) => c._T || 0));
    // Run this callback for each matching item and update the current result or UI.
    all.forEach((c) => {
      c._v = GV;
      c._T = GVT;
    });
  } else
    // Run this callback for each matching item and update the current result or UI.
    all.forEach((c) => {
      c._v = [...c._v];
      c._grp = null;
    });
  // Run this callback for each matching item and update the current result or UI.
  all.forEach((c) => c.offsetParent && paintC0(c));
}
// Render the requested visual and update the current canvas display.

function paintC0(cv) {
  // Stop this branch when the required data or view is unavailable.

  if (!D || !cv || !cv._d || !cv._v || !cv.parentNode) return;
  const parW = cv.parentNode.clientWidth;
  // Apply this branch only when the analyzer state matches this case.

  if (parW < 40) return;
  const { P, R } = cv._d,
    [v0, v1] = cv._v,
    W = Math.max(260, Math.floor(parW - 2)),
    M = D.modeSegs || [],
    // Choose the empty-data result or fallback for the current view.
    top = M.length ? 24 : 6;
  let ph = 180;
  // Apply this branch only when the analyzer state matches this case.

  if (cv.parentNode.style.height && cv.parentNode.clientHeight > 100) {
    ph = Math.max(
      85,
      Math.floor(
        (cv.parentNode.clientHeight - top - 36) / Math.max(1, P.length),
      ),
    );
  }
  const H = top + P.length * ph + 26,
    dp = devicePixelRatio || 1,
    pw = Math.round(W * dp),
    pht = Math.round(H * dp);
  // Apply this branch only when the analyzer state matches this case.

  if (cv.width !== pw || cv.height !== pht) {
    cv.width = pw;
    cv.height = pht;
    cv.style.width = W + "px";
    cv.style.height = H + "px";
  }
  cv._lw = W;
  cv._lh = H;
  cv._painted = 1;
  const g = cv.getContext("2d");
  g.setTransform(dp, 0, 0, dp, 0, 0);
  g.clearRect(0, 0, W, H);
  const st = getComputedStyle(document.documentElement),
    // Run this c helper and return or update the value used by the analyzer.
    c = (n) => st.getPropertyValue(n).trim(),
    L = 60,
    sp = v1 - v0,
    // Run this X helper and return or update the value used by the analyzer.
    X = (t) => L + ((t - v0) / sp) * (W - L - 12),
    step =
      [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600].find(
        (s) => sp / s <= 10,
      ) || 7200,
    // Run this lab helper and return or update the value used by the analyzer.
    lab = (t) =>
      step < 1
        ? // Select the matching value for this normal or fallback state.
          Math.floor(t / 60) + ":" + (t % 60).toFixed(1).padStart(4, "0")
        : fT(t),
    names = [...new Set(M.map((m) => m.n))],
    // Run this mc helper and return or update the value used by the analyzer.
    mc = (n) => `hsl(${(names.indexOf(n) * 67) % 360} 60% 50%)`;
  g.font = "11px system-ui,sans-serif";
  // Run this callback for each matching item and update the current result or UI.
  M.forEach((m) => {
    // Apply this branch only when the analyzer state matches this case.

    if (m.t1 < v0 || m.t0 > v1) return;
    const a = Math.max(L, X(m.t0)),
      b = Math.min(W - 12, X(m.t1)),
      w = Math.max(2, b - a);
    g.fillStyle = mc(m.n);
    g.globalAlpha = 0.1;
    g.fillRect(a, 2, w, H - 8);
    g.globalAlpha = 0.4;
    g.fillRect(a, 2, w, 16);
    g.globalAlpha = 1;
    g.fillStyle = c("--ink");
    g.textAlign = "left";
    // Apply this branch only when the analyzer state matches this case.

    if (w > 40) g.fillText(m.n, a + 4, 14);
  });
  const ys = [];
  cv._geo = { top, ph, n: P.length, h: ph - 48, W };
  // Run this callback for each matching item and update the current result or UI.
  P.forEach((p, i) => {
    const y0 = top + i * ph + 18,
      h = ph - 48,
      i0 = Math.max(0, bs(p.t, v0) - 1),
      i1 = Math.min(p.t.length, bs(p.t, v1) + 1);
    let lo = Infinity,
      hi = -Infinity;

    for (let j = i0; j < i1; j++) {
      const v = p.v[j];
      // Apply this branch only when the analyzer state matches this case.

      if (v < lo) lo = v;
      // Apply this branch only when the analyzer state matches this case.

      if (v > hi) hi = v;
    }
    // Skip missing or invalid values so they do not distort the analysis.

    if (!isFinite(lo)) {
      lo = 0;
      hi = 1;
    }
    // Apply this branch only when the analyzer state matches this case.

    if (hi === lo) {
      hi++;
      lo--;
    }
    // Run this Y helper and return or update the value used by the analyzer.
    const Y = (v) => y0 + h - ((v - lo) / (hi - lo)) * h;
    ys.push({ y0, h, Y, sp: hi - lo });
    g.fillStyle = c("--flagbg");

    for (const [a, b] of R || [])
      // Apply this branch only when the analyzer state matches this case.

      if (b >= v0 && a <= v1)
        g.fillRect(
          Math.max(L, X(a)),
          y0,
          Math.max(2, Math.min(W - 12, X(b)) - Math.max(L, X(a))),
          h,
        );
    g.strokeStyle = c("--grid");
    g.lineWidth = 1;
    g.fillStyle = c("--muted");
    g.textAlign = "right";

    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4,
        y = Y(v);
      g.beginPath();
      g.moveTo(L, y);
      g.lineTo(W - 12, y);
      g.stroke();
      g.fillText(fa(v, hi - lo), L - 5, y + 4);
    }
    g.textAlign = "center";

    for (let t = Math.ceil(v0 / step) * step; t <= v1; t += step) {
      const x = X(t);
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(x, y0 + h);
      g.stroke();
      g.fillText(lab(t), x, y0 + h + 14);
    }
    g.textAlign = "left";
    g.fillStyle = c("--ink");
    g.font = "bold 12px system-ui,sans-serif";
    g.fillText(p.name, L, y0 - 5);
    const nw = g.measureText(p.name).width;
    g.font = "11px system-ui,sans-serif";
    g.fillStyle = c("--muted");
    // Stop this branch when the required data or view is unavailable.

    if (!p._s) {
      let a = 1e99,
        b = -1e99,
        sm = 0;

      for (const x of p.v) {
        // Apply this branch only when the analyzer state matches this case.

        if (x < a) a = x;
        // Apply this branch only when the analyzer state matches this case.

        if (x > b) b = x;
        sm += x;
      }
      p._s = [a, sm / p.v.length, b];
    }
    g.fillText(
      ((p.desc ?? fdesc(p.name))
        ? " — " + (p.desc ?? fdesc(p.name)) + ". "
        : " — ") +
        "Whole log: lowest " +
        fx(p._s[0]) +
        ", average " +
        fx(p._s[1]) +
        ", highest " +
        fx(p._s[2]),
      L + nw,
      y0 - 5,
      Math.max(80, W - L - nw - 14),
    );
    g.save();
    g.beginPath();
    g.rect(L, y0, W - L - 12, h);
    g.clip();
    g.strokeStyle = c(p.color);
    g.lineWidth = 1.6;
    g.beginPath();
    const k = Math.max(1, Math.ceil((i1 - i0) / (W * 1.5)));
    let f = 1;

    for (let j = i0; j < i1; j += k) {
      const x = X(p.t[j]),
        y = Y(p.v[j]);
      // Select the matching value for this normal or fallback state.
      f ? (g.moveTo(x, y), (f = 0)) : g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
  });
  g.fillStyle = c("--muted");
  g.textAlign = "right";
  g.fillText("Time (minutes:seconds)", W - 12, H - 6);
  const mx = cv._m;
  // Skip missing or invalid values so they do not distort the analysis.

  if (mx != null && mx >= L && mx <= W - 12) {
    const t = v0 + ((mx - L) / (W - L - 12)) * sp;
    g.strokeStyle = c("--ink");
    g.globalAlpha = 0.5;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(mx, top);
    g.lineTo(mx, H - 26);
    g.stroke();
    g.globalAlpha = 1;
    const md = M.find((m) => t >= m.t0 && t <= m.t1);
    g.textAlign = "left";
    g.font = "bold 12px system-ui,sans-serif";
    // Select the matching value for this normal or fallback state.
    const hd = fT(t) + (md ? "  " + md.n : ""),
      hw = g.measureText(hd).width + 12,
      // Select the matching value for this normal or fallback state.
      hx = mx > W / 2 ? mx - hw - 6 : mx + 6;
    g.fillStyle = c("--card");
    g.fillRect(hx, top - 2, hw, 18);
    g.strokeStyle = c("--grid");
    g.strokeRect(hx, top - 2, hw, 18);
    g.fillStyle = c("--ink");
    g.fillText(hd, hx + 6, top + 11);
    // Run this callback for each matching item and update the current result or UI.
    P.forEach((p, i) => {
      const k = Math.min(p.t.length - 1, Math.max(0, bs(p.t, t)));
      const j =
          // Select the matching value for this normal or fallback state.
          k > 0 && Math.abs(p.t[k - 1] - t) < Math.abs(p.t[k] - t) ? k - 1 : k,
        x = X(p.t[j]),
        y = ys[i].Y(p.v[j]),
        s = p.name.split(" (")[0] + ": " + fxp(p, p.v[j], ys[i].sp);
      g.font = "12px system-ui,sans-serif";
      const w = g.measureText(s).width + 10,
        // Select the matching value for this normal or fallback state.
        bx = x > W / 2 ? x - w - 8 : x + 8,
        by = Math.max(ys[i].y0, Math.min(ys[i].y0 + ys[i].h - 16, y - 8));
      g.fillStyle = c(p.color);
      g.beginPath();
      g.arc(x, y, 4, 0, 7);
      g.fill();
      g.fillStyle = c("--card");
      g.fillRect(bx, by, w, 16);
      g.strokeStyle = c(p.color);
      g.strokeRect(bx, by, w, 16);
      g.fillStyle = c("--ink");
      g.fillText(s, bx + 5, by + 12);
    });
  }
}
const GDESC = {
  ATT: "attitude: roll, pitch, yaw",
  IMU: "accelerometer",
  GYR: "gyro",
  MAG: "compass",
  BAT: "battery",
  GPS: "GPS",
  RCOU: "motor outputs",
  RCIN: "radio stick inputs",
  BARO: "barometer",
  VIBE: "vibration",
  MODE: "flight mode",
  XKF1: "estimated position and speed",
  RATE: "rate controller, wanted vs actual",
  ESC: "ESC telemetry",
  CTUN: "throttle and altitude control",
};
const FDESC = {
  Volt: "voltage (V)",
  Curr: "current (A)",
  CurrTot: "used mAh",
  Roll: "roll angle (deg)",
  Pitch: "pitch angle (deg)",
  Yaw: "heading (deg)",
  DesRoll: "wanted roll (deg)",
  DesPitch: "wanted pitch (deg)",
  DesYaw: "wanted heading (deg)",
  Lat: "latitude",
  Lng: "longitude",
  Alt: "height (m)",
  Spd: "ground speed (m/s)",
  NSats: "satellites",
  HDop: "position error, lower is better",
  Status: "fix type",
  MagX: "compass X (milligauss)",
  MagY: "compass Y",
  MagZ: "compass Z",
  AccX: "acceleration X (m/s²)",
  AccY: "acceleration Y",
  AccZ: "acceleration Z",
  GyrX: "roll rate (rad/s)",
  GyrY: "pitch rate (rad/s)",
  GyrZ: "yaw rate (rad/s)",
  Mode: "flight mode number",
  ThO: "throttle output (0 to 1)",
  R: "actual roll rate (deg/s)",
  P: "actual pitch rate (deg/s)",
  Y: "actual yaw rate (deg/s)",
  RDes: "wanted roll rate (deg/s)",
  PDes: "wanted pitch rate",
  YDes: "wanted yaw rate",
  Press: "air pressure (Pa)",
  Accel: "accelerometer vibration",
  Gyro: "gyro vibration",
  PN: "north position (m)",
  PE: "east position (m)",
  PD: "down position (m)",
  VN: "north speed (m/s)",
  VE: "east speed (m/s)",
  VD: "down speed (m/s)",
};
const FKD = {
  "BARO.Alt": "barometer height above the take-off point (m)",
  "GPS.Alt": "GPS height above sea level (m)",
};
// Run this fdesc helper and return or update the value used by the analyzer.

const fdesc = (k) => {
  // Apply this branch only when the analyzer state matches this case.

  if (FKD[k]) return FKD[k];
  const f = k.split(".")[1] || "";
  // Select the matching value for this normal or fallback state.
  return FDESC[f] || (/^C\d+$/.test(f) ? "output " + f.slice(1) : "");
};
// Run this pxAlias helper and return or update the value used by the analyzer.

function pxAlias(S) {
  // Run this al helper and return or update the value used by the analyzer.
  const al = (n, k, sc) => {
      // Stop this branch when the required data or view is unavailable.

      if (S[k] && !S[n])
        // Select the matching value for this normal or fallback state.
        S[n] = { t: S[k].t, v: sc ? S[k].v.map((x) => x * sc) : S[k].v };
    },
    R = 57.29578;

  for (let i = 0; i < 3; i++) {
    const x = "XYZ"[i];
    al("MAG.Mag" + x, `vehicle_magnetometer.magnetometer_ga[${i}]`);
    al("GYR.Gyr" + x, `vehicle_angular_velocity.xyz[${i}]`);
    al("GYR.Gyr" + x, `sensor_combined.gyro_rad[${i}]`);
    al("IMU.Acc" + x, `vehicle_acceleration.xyz[${i}]`);
    al("IMU.Acc" + x, `sensor_combined.accelerometer_m_s2[${i}]`);
    al("RATE." + "RPY"[i], `vehicle_angular_velocity.xyz[${i}]`, R);
    al(
      "RATE." + "RPY"[i] + "Des",
      `vehicle_rates_setpoint.${["roll", "pitch", "yaw"][i]}`,
      R,
    );
  }

  for (let i = 0; i < 16; i++) {
    al("RCOU.C" + (i + 1), `actuator_outputs.output[${i}]`);
    al("RCIN.C" + (i + 1), `input_rc.values[${i}]`);
    al("ESC.RPM" + (i + 1), `esc_status.esc[${i}].esc_rpm`);
    al("ESC.Curr" + (i + 1), `esc_status.esc[${i}].esc_current`);
  }
  for (let i = 0; i < 12; i++)
    al(`motor[${i}]`, `actuator_motors.control[${i}]`);
  [
    ["BAT.Volt", "battery_status.voltage_v"],
    ["BAT.Curr", "battery_status.current_a"],
    ["BAT.CurrTot", "battery_status.discharged_mah"],
    ["GPS.NSats", "vehicle_gps_position.satellites_used"],
    ["GPS.HDop", "vehicle_gps_position.hdop"],
    ["GPS.Spd", "vehicle_gps_position.vel_m_s"],
    ["GPS.Status", "vehicle_gps_position.fix_type"],
    ["BARO.Alt", "vehicle_air_data.baro_alt_meter"],
    ["BARO.Press", "vehicle_air_data.baro_pressure_pa"],
    ["MODE.Mode", "vehicle_status.nav_state"],
    ["XKF1.PN", "vehicle_local_position.x"],
    ["XKF1.PE", "vehicle_local_position.y"],
    ["XKF1.PD", "vehicle_local_position.z"],
    ["XKF1.VN", "vehicle_local_position.vx"],
    ["XKF1.VE", "vehicle_local_position.vy"],
    ["XKF1.VD", "vehicle_local_position.vz"],
    ["VIBE.Accel", "vehicle_imu_status.accel_vibration_metric"],
    ["VIBE.Gyro", "vehicle_imu_status.gyro_vibration_metric"],
    ["CTUN.ThO", "actuator_controls_0.control[3]"],
    ["RSSI.RXRSSI", "input_rc.rssi"],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach((a) => al(...a));
  al("CTUN.ThO", "vehicle_thrust_setpoint.xyz[2]", -1);
  // Run this gl helper and return or update the value used by the analyzer.
  const gl = (n, k, sc) => {
    const o = S[k];
    // Stop this branch when the required data or view is unavailable.

    if (o && !S[n]) {
      const m = Math.abs(o.v[o.v.length >> 1] || 0);
      // Select the matching value for this normal or fallback state.
      S[n] = { t: o.t, v: m > 1000 ? o.v.map((x) => x * sc) : o.v };
    }
  };
  [
    "vehicle_gps_position.lat",
    "sensor_gps.latitude_deg",
    "sensor_gps.lat",
    "vehicle_global_position.lat",
    // Run this callback for each matching item and update the current result or UI.
  ].forEach((k) => gl("GPS.Lat", k, 1e-7));
  [
    "vehicle_gps_position.lon",
    "sensor_gps.longitude_deg",
    "sensor_gps.lon",
    "vehicle_global_position.lon",
    // Run this callback for each matching item and update the current result or UI.
  ].forEach((k) => gl("GPS.Lng", k, 1e-7));
  al("GPS.Alt", "vehicle_gps_position.alt", 0.001);
  al("GPS.Alt", "sensor_gps.alt", 0.001);
  al("GPS.Alt", "sensor_gps.altitude_msl_m");
  al("GPS.NSats", "sensor_gps.satellites_used");
  al("GPS.HDop", "sensor_gps.hdop");
  al("GPS.Spd", "sensor_gps.vel_m_s");
  // Run this qe helper and return or update the value used by the analyzer.
  const qe = (pre, key) => {
    const q = [0, 1, 2, 3].map((i) => S[`${key}[${i}]`]);
    // Apply this branch only when the analyzer state matches this case.

    if (!q.every(Boolean)) return;
    const r = [],
      p = [],
      y = [];

    for (let i = 0; i < q[0].v.length; i++) {
      const [w, x, b, z] = q.map((s) => s.v[i]);
      r.push(Math.atan2(2 * (w * x + b * z), 1 - 2 * (x * x + b * b)) * R);
      p.push(Math.asin(Math.max(-1, Math.min(1, 2 * (w * b - z * x)))) * R);
      y.push(Math.atan2(2 * (w * z + x * b), 1 - 2 * (b * b + z * z)) * R);
    }
    const t = q[0].t;
    S[pre + "Roll"] = { t, v: r };
    S[pre + "Pitch"] = { t, v: p };
    S[pre + "Yaw"] = { t, v: y };
  };
  qe("ATT.", "vehicle_attitude.q");
  qe("ATT.Des", "vehicle_attitude_setpoint.q_d");
}

/* ---------- researched root-cause details and sources ---------- */
const AXP = {
  ap: [
    "ATC_RAT_RLL_P and ATC_RAT_RLL_D",
    "ATC_RAT_PIT_P and ATC_RAT_PIT_D",
    "ATC_RAT_YAW_P",
  ],
  px4: [
    "MC_ROLLRATE_P and MC_ROLLRATE_D",
    "MC_PITCHRATE_P and MC_PITCHRATE_D",
    "MC_YAWRATE_P",
  ],
  inav: ["mc_p_roll and mc_d_roll", "mc_p_pitch and mc_d_pitch", "mc_p_yaw"],
  bf: ["p_roll and d_roll", "p_pitch and d_pitch", "p_yaw"],
};
const ENR = {
  // Run this mag helper and return or update the value used by the analyzer.
  mag(r) {
    // Apply this branch only when the analyzer state matches this case.

    if (r.v === "na") return;
    const tr = tri([
        /^MAG\.Mag[XYZ]$/,
        /magnetometer_ga\[\d\]/,
        /^magADC\[\d\]/,
      ]),
      cg = G(CUR);
    // Apply this branch only when the analyzer state matches this case.

    if (!cg) {
      // Apply this branch only when the analyzer state matches this case.

      if (fam() === "ap")
        r.sw = [
          "COMPASS_MOTCT=0|ArduPilot users report that without a current sensor the stored motor compensation does more harm than good; move the compass away from the power wires instead",
        ];
      return;
    }
    // Use this fallback when the required flight-log channel is missing.

    if (!tr) return;
    const a = ds(tr[0], 4000),
      b = align(a, ds(tr[1], 4000)),
      c = align(a, ds(tr[2], 4000)),
      I = align(a, ds(cg, 4000)),
      mu0 = mean(a.v.map((x, i) => Math.hypot(x, b.v[i], c.v[i]))),
      // Select the matching value for this normal or fallback state.
      sc = mu0 < 5 ? 1000 : 1,
      s = [a, b, c].map((q) => slope(I.v, q.v) * sc),
      span = pct(I.v, 0.95) - pct(I.v, 0.05),
      pc = ((Math.hypot(...s) * span) / (mu0 * sc)) * 100;
    r.saw.push(
      `Current alone moves the compass reading by about ${pc.toFixed(0)}% of the earth’s field at full power. The ArduPilot guide treats under 30% as good and over 60% as a sign to move the compass away from the power wires.`,
      `Shift per amp: X ${s[0].toFixed(2)}, Y ${s[1].toFixed(2)}, Z ${s[2].toFixed(2)} milligauss.`,
    );
    // Apply this branch only when the analyzer state matches this case.

    if (pc > 30 && fam() === "ap")
      r.sw = [
        "COMPASS_MOTCT=2|use current-based compensation, then run the CompassMot procedure or MagFit on this log to get COMPASS_MOT_X/Y/Z (I do not guess the values because the sign matters)",
        "Move the GPS/compass up on a mast first|ArduPilot forum cases needed about 12 cm of boom to get under 30%",
      ];
  },
  // Run this vib helper and return or update the value used by the analyzer.
  vib(r) {
    // Apply this branch only when the analyzer state matches this case.

    if (r.v === "na") return;
    // Apply this branch only when the analyzer state matches this case.

    if (fam() === "px4")
      r.fix.unshift(
        "PX4 docs: do not fix high vibration with filter tuning. Fix the hardware first.",
      );
    const ck = Object.keys(D.S)
        .filter((k) => /^VIBE\.Clip/.test(k))
        .map((k) => arrMax(D.S[k].v)),
      // Choose the empty-data result or fallback for the current view.
      n = ck.length ? arrMax(ck) : 0;
    // Apply this branch only when the analyzer state matches this case.

    if (n > 0) {
      r.saw.push(
        // Select the matching value for this normal or fallback state.
        `The accelerometer clipped ${n} time${n > 1 ? "s" : ""}. Clipping means the shaking was larger than the sensor can measure, so the position and height estimates can be wrong.`,
      );
      // Apply this branch only when the analyzer state matches this case.

      if (r.v === "ok") r.v = "warn";
    }
    const tg = G(THR),
      p0 = r.P[0];
    // Continue only while enough samples or items are available.

    if (tg && p0 && p0.t.length > 20) {
      const rr = pear(p0.v, align(p0, ds(tg, 6000)).v);
      r.saw.push(
        rr > 0.5
          ? `Shaking grows with throttle (r = ${rr.toFixed(2)}). That points to props or motors that are unbalanced or damaged.`
          : rr < 0.2
            ? `Shaking does not follow throttle (r = ${rr.toFixed(2)}). That points to a loose part, frame resonance or how the flight controller is mounted.`
            : `Shaking follows throttle a little (r = ${rr.toFixed(2)}).`,
      );
    }
    // Apply this branch only when the analyzer state matches this case.

    if (/^(ap)$/.test(fam()))
      r.saw.push(
        "ArduPilot guide: under 30 m/s² is acceptable, above 30 can cause problems, above 60 almost always breaks altitude and position hold.",
      );
  },
  // Run this motors helper and return or update the value used by the analyzer.
  motors(r) {
    if (r.P.length < 4) return;
    r.saw.push(
      "The log records controller outputs only; physical motor placement and fault causes are not inferred from average command values.",
    );
  },
  // Run this osc helper and return or update the value used by the analyzer.
  osc(r) {
    const tr = tri([
      /^GYR\.Gyr[XYZ]$/,
      /^IMU\.Gyr[XYZ]$/,
      /^gyroADC\[\d\]/,
      /angular_velocity.*xyz\[\d\]/,
      /sensor_gyro.*\.[xyz]$/,
    ]);
    // Use this fallback when the required flight-log channel is missing.

    if (!tr) return;
    const q = tr.map((s) => {
        const h = hp(ds(s, 20000));
        return Math.sqrt(mean(h.v.map((x) => x * x)));
      }),
      tot = q.reduce((x, y) => x + y, 0) || 1,
      i = q.indexOf(arrMax(q)),
      nm = ["roll", "pitch", "yaw"][i];
    r.saw.push(
      `Roughest axis: ${nm}. Share of the gyro roughness: roll ${((q[0] / tot) * 100).toFixed(0)}%, pitch ${((q[1] / tot) * 100).toFixed(0)}%, yaw ${((q[2] / tot) * 100).toFixed(0)}%.`,
    );
    // Apply this branch only when the analyzer state matches this case.

    if (r.v === "bad" || r.v === "warn")
      r.sw = [
        `Lower ${AXP[fam()][i]} first, by about 10 to 20%|${nm} is the roughest axis, so change only that one and test again`,
      ];
  },
};
// Run this callback for each matching item and update the current result or UI.
Object.keys(ENR).forEach((id) => {
  const o = checks[id];
  checks[id] = () => {
    const r = o();
    try {
      ENR[id](r);
    } catch (e) {}
    return r;
  };
});
PF.mag.ap = [
  "Run MagFit on this log, or the CompassMot procedure|they fit the motor-current compensation (COMPASS_MOT_X/Y/Z) from real data",
  "COMPASS_USE=0 (or COMPASS_USE2 / COMPASS_USE3=0) for an internal compass with strong interference|many ArduPilot users fly only the external compass",
  "COMPASS_TYPEMASK|can switch off a noisy internal compass driver completely",
];
PF.vib.ap = [
  "INS_HNTCH_ENABLE=1|turn on the harmonic notch",
  "INS_HNTCH_MODE=3 (ESC telemetry) or 1 (throttle)|3 follows real motor RPM; 1 is the simplest start",
  "INS_HNTCH_REF=MOT_THST_HOVER, INS_HNTCH_FREQ=hover noise frequency, INS_HNTCH_BW=half of FREQ|take the frequency from the FFT of your own log",
  "INS_HNTCH_HMNCS=3, INS_HNTCH_ATT=40|also filter the second harmonic with enough attenuation",
  "INS_LOG_BAT_MASK=1, INS_LOG_BAT_OPT=4|log raw IMU data to see the real noise peaks; re-run AutoTune after the notch works",
];
PF.vib.px4 = [
  "IMU_GYRO_DNF_EN=1|dynamic notch from ESC RPM (bit 0); needs ESC RPM feedback and correct DSHOT_MOT_POL pole counts",
  "IMU_GYRO_NF0_FRQ and IMU_GYRO_NF0_BW|static notch if Flight Review shows one narrow noise peak (set SDLOG_PROFILE for high-rate logs)",
  "IMU_GYRO_CUTOFF (default 30 Hz) and IMU_DGYRO_CUTOFF|raise in 10 Hz steps only while the noise stays low; lower values mean less noise but more delay",
  "Check MC_ROLLRATE_D and MC_PITCHRATE_D|too much D can look like vibration",
];
PF.vib.bf = [
  "dshot_bidir=ON|the RPM filter then starts automatically (rpm_filter_harmonics=3, rpm_filter_min_hz=100)",
  "dyn_notch_count=1|once the RPM filter works it does most of the job",
  "Lower d_roll and d_pitch, or the D-term lowpass cutoffs, if motors are hot|D amplifies gyro noise 10 to 100 times",
  "Check props, motor bearings and frame screws|noise at 100 to 250 Hz is often frame resonance or loose parts",
];
PF.alt.ap = [
  "BARO_FLTR_RNG=2|rejects barometer spikes from prop wash (suggested by ArduPilot users; check your version)",
  "EK3_SRC1_POSZ=1 (baro) or 3 (GPS)|which height source the EKF trusts",
  "Add a second barometer (BARO2) if you can|lets the EKF cross-check them",
];
const SRC = {
  mag: [
    [
      "ap",
      "ArduPilot: advanced compass setup (CompassMot)",
      "https://ardupilot.org/copter/docs/common-compass-setup-advanced.html",
    ],
    [
      "ap",
      "ArduPilot: diagnosing problems with logs",
      "https://www.ardupilot.org/dev/docs/common-diagnosing-problems-using-logs.html",
    ],
    [
      "ap",
      "ArduPilot: MagFit",
      "https://ardupilot.org/plane/docs/common-magfit.html",
    ],
    [
      "ap",
      "Forum: 120 mm boom to get interference under 30%",
      "https://discuss.ardupilot.org/t/it-took-a-120mm-boom-to-get-mag-interference-down-to-30/142421",
    ],
    [
      "inav",
      "INAV forum: toilet bowling",
      "https://intofpv.com/t-inav-toilet-bowling",
    ],
  ],
  vib: [
    [
      "ap",
      "ArduPilot: diagnosing problems with logs",
      "https://www.ardupilot.org/dev/docs/common-diagnosing-problems-using-logs.html",
    ],
    [
      "ap",
      "Forum: hexacopter vibration and notch settings",
      "https://discuss.ardupilot.org/t/hexacopter-vibration-help-needed/108068",
    ],
    [
      "px4",
      "PX4: filter tuning and control latency",
      "https://docs.px4.io/main/en/config_mc/filter_tuning.html",
    ],
    [
      "px4",
      "PX4 forum: vibration and altitude steps",
      "https://discuss.px4.io/t/uncommanded-altitude-steps-in-position-mode-ekf-is-healthy-but-thrust-setpoint-surges-micoair-h743/48578",
    ],
    [
      "bf",
      "Betaflight: PID tuning guide",
      "https://betaflight.com/docs/wiki/guides/current/PID-Tuning-Guide",
    ],
    [
      "bf",
      "Betaflight: DShot RPM filtering",
      "https://betaflight.com/docs/wiki/guides/current/DSHOT-RPM-Filtering",
    ],
  ],
  osc: [
    [
      "px4",
      "PX4: filter tuning and control latency",
      "https://docs.px4.io/main/en/config_mc/filter_tuning.html",
    ],
    [
      "bf",
      "Betaflight: PID tuning guide",
      "https://betaflight.com/docs/wiki/guides/current/PID-Tuning-Guide",
    ],
  ],
  alt: [
    [
      "ap",
      "Forum: altitude problem (baro foam, BARO_FLTR_RNG)",
      "https://discuss.ardupilot.org/t/quadcopter-altitude-problem/143260",
    ],
    [
      "ap",
      "Forum: AltHold shoots up",
      "https://discuss.ardupilot.org/t/althold-copter-shoots-to-the-skies/21100",
    ],
  ],
};

/* ---------- satellite map ---------- */
// Run this satMap helper and return or update the value used by the analyzer.

function satMap(P) {
  // Skip missing or invalid values so they do not distort the analysis.

  if (!P.geo) return null;
  const el = E("div", "sum"),
    box = E("div"),
    im = E("div"),
    cv = E("canvas"),
    ph = E("div"),
    nt = E("p", "muted"),
    la0 = P.geo.la,
    lo0 = P.geo.lo,
    kk = 111320 * Math.cos((la0 * Math.PI) / 180),
    H = 420;
  const la = P.n.map((n) => la0 + n / 111320),
    lo = P.e.map((e) => lo0 + e / kk),
    // Run this px helper and return or update the value used by the analyzer.
    px = (a, z) => ((a + 180) / 360) * 2 ** z * 256,
    // Run this py helper and return or update the value used by the analyzer.
    py = (a, z) =>
      ((1 -
        Math.log(
          Math.tan((a * Math.PI) / 180) + 1 / Math.cos((a * Math.PI) / 180),
        ) /
          Math.PI) /
        2) *
      2 ** z *
      256;
  let W = 0,
    z = 18,
    ox = 0,
    oy = 0;
  el.innerHTML = "<b>Flight path on a satellite map</b>";
  box.style.cssText = `position:relative;height:${H}px;overflow:hidden;border-radius:8px;background:#26322e;margin-top:8px`;
  im.style.cssText = "position:absolute;inset:0";
  cv.style.cssText = "position:absolute;left:0;top:0";
  ph.style.cssText =
    "position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;color:#fff;padding:20px";
  ph.textContent =
    "Satellite pictures can’t load in this web version because the host blocks outside images. The path is still drawn. Use the desktop app, or the link below.";
  box.append(im, ph, cv);
  const lk = document.createElement("a");
  lk.href = `https://www.google.com/maps/@${la0},${lo0},18z/data=!3m1!1e3`;
  lk.target = "_blank";
  lk.rel = "noopener";
  lk.textContent = "Open this spot in Google Maps satellite view";
  nt.append("Imagery © Esri, Maxar, Earthstar Geographics. ", lk);
  el.append(box, nt);
  // Run this build helper and return or update the value used by the analyzer.

  function build() {
    W = Math.max(300, el.clientWidth - 32);
    box.style.width = W + "px";
    im.innerHTML = "";
    const a = arrMin(la),
      b = arrMax(la),
      c = arrMin(lo),
      d = arrMax(lo);
    z = 18;

    while (
      z > 3 &&
      (px(d, z) - px(c, z) > W * 0.8 || py(a, z) - py(b, z) > H * 0.8)
    )
      z--;
    ox = (px(c, z) + px(d, z)) / 2 - W / 2;
    oy = (py(a, z) + py(b, z)) / 2 - H / 2;

    for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++)
      for (
        let ty = Math.floor(oy / 256);
        ty <= Math.floor((oy + H) / 256);
        ty++
      ) {
        const i = new Image();
        i.style.cssText = `position:absolute;left:${tx * 256 - ox}px;top:${ty * 256 - oy}px;width:256px;height:256px`;
        i.alt = "";
        i.onerror = () => {
          i.remove();
          ph.style.display = "flex";
        };
        i.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
        im.append(i);
      }
  }
  // Run this upd helper and return or update the value used by the analyzer.

  function upd(i) {
    // Apply this branch only when the analyzer state matches this case.

    if (Math.max(300, el.clientWidth - 32) !== W) build();
    const dp = devicePixelRatio || 1;
    cv.width = W * dp;
    cv.height = H * dp;
    cv.style.width = W + "px";
    cv.style.height = H + "px";
    const g = cv.getContext("2d");
    g.scale(dp, dp);
    // Run this X helper and return or update the value used by the analyzer.
    const X = (j) => px(lo[j], z) - ox,
      // Run this Y helper and return or update the value used by the analyzer.
      Y = (j) => py(la[j], z) - oy,
      M = D.modeSegs || [],
      nm = [...new Set(M.map((m) => m.n))];
    g.lineWidth = 3.5;
    g.lineJoin = "round";

    for (let j = 1; j < la.length; j++) {
      const m = M.find((m) => P.t[j] >= m.t0 && P.t[j] <= m.t1);
      g.strokeStyle = m
        ? `hsl(${(nm.indexOf(m.n) * 67) % 360} 85% 55%)`
        : "#ffd54f";
      g.beginPath();
      g.moveTo(X(j - 1), Y(j - 1));
      g.lineTo(X(j), Y(j));
      g.stroke();
    }
    // Run this dot helper and return or update the value used by the analyzer.
    const dot = (j, f, l) => {
      g.fillStyle = f;
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(X(j), Y(j), 7, 0, 7);
      g.fill();
      g.stroke();
      g.fillStyle = "#fff";
      g.font = "bold 12px system-ui";
      g.fillText(l, X(j) + 10, Y(j) - 8);
    };
    dot(0, "#2e7d32", "Start");
    dot(la.length - 1, "#c62828", "End");
    dot(i, "#ff9800", "Now");
  }
  return { el, upd };
}

/* ---------- question understanding, raw-value formatting, richer explanations ---------- */
let qs = [];
const KW = [
  [/mag|compass|heading|toilet/, "mag"],
  [/vib|shak|jello|noise/, "vib"],
  [/oscill|wobble|tune|pid|unstable|twitch/, "osc"],
  [
    /motor|esc|prop|desync|thrust|spin|rpm|uneven|balance|more power|harder/,
    "motors",
  ],
  [/batt|volt|sag|power|brown|current/, "batt"],
  [/gps|sat|position|hdop|drift/, "gps"],
  [/error|fail|crash|message|warn|event|why|what happened/, "events"],
  [/anomal|spike|glitch|everything|all param/, "scan"],
  [/alt|height|baro|climb|descen|sink/, "alt"],
];
const STOP = new Set(
  "did the any was why how and for with there what when which have has from that this drone flight log show tell about more than high low too are does can you your please give where who".split(
    " ",
  ),
);
const SYN = {
  rssi: "rssi",
  radio: "rcin|rssi",
  signal: "rssi",
  link: "rssi|lq",
  speed: "spd",
  gyro: "gyr",
  accel: "acc",
  throttle: "tho",
  servo: "rcou",
  temperature: "temp",
  stick: "rcin",
  sticks: "rcin",
  yaw: "yaw",
  pitch: "pitch",
  roll: "roll",
  lat: "lat",
  long: "lng|lon",
};
// Locate and return the matching channel, item, or setting.

function qfind(q) {
  // Stop this branch when the required data or view is unavailable.

  if (!D) return [];
  const out = [],
    keys = Object.keys(D.S);

  for (const w of q.toLowerCase().split(/[^a-z0-9_.\[\]]+/)) {
    // Apply this branch only when the analyzer state matches this case.

    if (!w || STOP.has(w)) continue;
    // Apply this branch only when the analyzer state matches this case.

    if (INT.some(([, re]) => re.test(w)) && !SYN[w]) continue;
    // Continue only while enough samples or items are available.

    if (w.length < 4 && !SYN[w]) continue;
    const pats = (SYN[w] || w).split("|"),
      ex = keys.filter((k) => k.toLowerCase() === w);
    (ex.length
      ? ex
      : keys.filter((k) => pats.some((p) => k.toLowerCase().includes(p)))
    )
      .slice(0, 4)
      // Run this callback for each matching item and update the current result or UI.
      .forEach((k) => out.push(k));
  }
  return [...new Set(out)].slice(0, 8);
}
// Run this fx helper and return or update the value used by the analyzer.

const fx = (n) =>
    // Select the matching value for this normal or fallback state.
    Math.abs(n) >= 1e5 ? n.toFixed(2) : String(+n.toPrecision(9)),
  // Run this fa helper and return or update the value used by the analyzer.
  fa = (n, sp) =>
    n.toFixed(Math.min(8, Math.max(0, 2 - Math.floor(Math.log10(sp || 1))))),
  // Run this fxp helper and return or update the value used by the analyzer.
  fxp = (p, n, sp) =>
    /lat|lng|lon/i.test(p.name)
      ? n.toFixed(7)
      : n.toFixed(
          Math.min(8, Math.max(0, 3 - Math.floor(Math.log10(sp || 1)))),
        );
Object.assign(FDESC, {
  MagX: "compass X (raw log units: milligauss on ArduPilot, gauss on PX4)",
  MagY: "compass Y",
  MagZ: "compass Z",
  RXRSSI:
    "radio link signal strength, higher is better (scale depends on the receiver)",
  RXLQ: "radio link quality, higher is better",
  Lat: "latitude (degrees)",
  Lng: "longitude (degrees)",
});
Object.assign(GDESC, { RSSI: "radio link strength" });
Object.assign(EXPL, {
  mag: "The compass (magnetometer) measures the earth’s magnetic field to find north. Battery wires, ESCs and motors make their own magnetic field when current flows, and it grows with throttle. If that field is strong, the flight controller believes it is facing the wrong way and keeps correcting. You notice this as yaw drift, slow circling (toilet bowling) in Loiter or PosHold, or a sudden flyaway. This check measures how the compass strength moves with your current or throttle and how many percent of the earth’s field the current adds.",
  vib: "Vibration is shaking from props, motors and frame. The accelerometer and gyro feel it too, and when it is large the flight controller can no longer tell real movement from shaking. Heavy vibration makes altitude and position hold drift or surge, makes motors run hot, and can saturate (clip) the accelerometer. This check measures how big the shaking is, whether it clips the sensor, and whether it grows with throttle (props and motors) or stays constant (frame, mounting).",
  osc: "Oscillation is a fast wobble of the drone around one axis. It appears when the controller over-corrects (gains too high) or when noise reaches the controller through the gyro. This check measures how rough the gyro signal is in each second, finds the worst moments, and tells you which axis (roll, pitch or yaw) is the roughest.",
  motors:
    "Motor output channels are controller commands, not direct measurements of motor speed or torque. Unequal averages can occur during normal maneuvers; this log alone may not reveal the physical motor layout or a hardware fault.",
  batt:
    "This check reports the voltage and current that were recorded. It does not infer a battery cell count or per-cell condition from pack voltage alone.",
  gps: "GPS gives the drone its position for holding, returning home and navigating. More satellites and a low HDOP number (the geometry error, lower is better) mean a more trustworthy position. When the fix gets weak, position hold can drift, and return-to-home can fail.",
  alt: "The barometer finds height from air pressure and GPS finds it from satellites. They should rise and fall together. A barometer is disturbed by prop wash, sunlight and temperature; GPS height is only accurate to a few meters. A big or growing gap means one of them is drifting, and altitude hold will follow the wrong one.",
  events:
    "These are warnings and errors the flight controller wrote down itself during the flight, such as failsafes, EKF problems and battery warnings. They are the most direct evidence of what the autopilot noticed, so the earliest one is often the trigger.",
  scan: "This looks at every recorded signal for sudden jumps that normal flying does not cause, such as a sensor glitch, a loose wire or a brown-out.",
  custom:
    "Each graph is one channel from your log, drawn against time with its own vertical scale. The numbers are the raw values stored in the log, so they match what you would see in the firmware’s own log viewer.",
});

/* ---------- plain-language guide: units and which direction is good ---------- */
const DIRL = {
  high: "▲ Higher is better",
  low: "▼ Lower is better",
  steady: "◆ Steady is best",
  info: "ℹ No good or bad value",
};
const GUIDE = [
  [
    /baro.*alt|^baroalt|ctun\.balt/i,
    "steady",
    "m",
    "Height above the take-off point from air pressure, so it starts at 0 (GPS height is different, it starts at the ground’s height above sea level). Look for a smooth line. Sudden jumps when the drone did not really move up or down mean wind or prop wash is disturbing the sensor.",
  ],
  [
    /gps.*alt|^gps\.alt|altitude_msl|gps_altitude/i,
    "info",
    "m",
    "Height above sea level from GPS, so it starts at the ground’s own height (for example 900 m) and not at 0. Only the change matters: a 40 m climb shows as +40. GPS height is only accurate to a few meters.",
  ],
  [
    /press/i,
    "info",
    "Pa",
    "Air pressure. It falls about 12 Pa for every meter you climb, so the line goes down when the drone goes up.",
  ],
  [
    /volt|vbat/i,
    "high",
    "V",
    "A full battery is about 4.2 V per cell (a 6-cell pack: 25.2 V). Below 3.5 V per cell is low, and under 3.3 V per cell damages the battery. A small dip under load is normal.",
  ],
  [
    /curr|amperage/i,
    "low",
    "A",
    "Current drawn from the battery. Short peaks at take-off or fast climbs are normal. Staying close to the battery’s maximum rating for a long time is a warning.",
  ],
  [
    /mah|energy|currtot|discharged/i,
    "low",
    "mAh",
    "Battery used so far, so it only goes up. Compare it with the battery size: using more than about 80% of the capacity is too deep.",
  ],
  [
    /clip/i,
    "low",
    "count",
    "Should stay at 0. Any rise means the shaking was stronger than the sensor can measure.",
  ],
  [
    /vib/i,
    "low",
    "m/s²",
    "Shaking. Under 15 is good, 15 to 30 is acceptable, above 30 can cause problems and above 60 almost always breaks altitude and position hold.",
  ],
  [
    /nsat|satellites/i,
    "high",
    "satellites",
    "10 or more is good. Below 6 the position is weak.",
  ],
  [
    /hdop/i,
    "low",
    "number",
    "Position error. Under 1.5 is great, 1.5 to 2.5 is okay, above 2.5 is weak. Some logs store it multiplied by 100.",
  ],
  [
    /rssi|\blq\b|rxlq/i,
    "high",
    "signal",
    "Radio link strength. A drop below about half of its best value usually means distance, a blocked antenna or interference.",
  ],
  [
    /spd|speed|vel_m_s/i,
    "info",
    "m/s",
    "Ground speed. 1 m/s is 3.6 km/h. Compare it with how fast you meant to fly.",
  ],
  [
    /att\.(roll|pitch)|attitude\[[01]\]|^roll|^pitch/i,
    "steady",
    "degrees",
    "0 means level. A big angle means the drone is leaning to move, which is normal during fast flying. Staying above about 30° for a long time is aggressive.",
  ],
  [
    /yaw|heading/i,
    "info",
    "degrees",
    "The direction the nose points, 0 to 360 (0 is north). Not good or bad. A slow unwanted drift can point to a compass problem.",
  ],
  [
    /rcou|motor\[|actuator_outputs|output\[/i,
    "low",
    "1000 to 2000",
    "Motor command, 1000 is off and 2000 is full power. Lower means less effort. Staying above about 1900 means no power is left for corrections, and a motor that is 15% or more above the others points to uneven weight or a weak motor.",
  ],
  [
    /rcin|input_rc|rccommand/i,
    "info",
    "1000 to 2000",
    "Your stick positions. 1500 is the middle, 1000 and 2000 are the ends.",
  ],
  [
    /mag/i,
    "steady",
    "milligauss",
    "Compass strength per direction. It should stay smooth. If it moves up and down with throttle or current, the motors or wires are disturbing the compass. The total is normally about 250 to 650.",
  ],
  [
    /gyr|angular_velocity/i,
    "low",
    "rad/s",
    "How fast the drone is turning. Near 0 when steady. A thick noisy band means shaking or a wobble.",
  ],
  [
    /acc[xyz]|^imu\.acc|acceleration/i,
    "info",
    "m/s²",
    "Acceleration, including gravity. When the drone is level and still, the Z value is about −9.8 (or +9.8 depending on the log).",
  ],
  [
    /tho|throttle|thrust/i,
    "low",
    "0 to 1",
    "Throttle output. Lower means less effort. A hover is usually 0.3 to 0.5, and near 1.0 means there is no power left.",
  ],
  [
    /mode|nav_state/i,
    "info",
    "mode number",
    "A step graph. Each level is one flight mode. Not good or bad.",
  ],
  [
    /rate\./i,
    "steady",
    "deg/s",
    "Turning speed. The actual line should closely follow the wanted line. A big gap means a wobble or weak response.",
  ],
  [
    /temp/i,
    "low",
    "°C",
    "Temperature. Cooler is better, very hot parts can fail.",
  ],
  [
    /rpm/i,
    "info",
    "rpm",
    "Motor speed. The four motors should be close to each other.",
  ],
  [
    /^xkf1\.|local_position/i,
    "info",
    "m or m/s",
    "The flight controller’s own estimate of position and speed. Not good or bad.",
  ],
];
// Run this guide helper and return or update the value used by the analyzer.

function guide(k) {
  const isBetaflight = D && /Betaflight/i.test(D.fw || ""),
    isBetaflightCsv = isBetaflight && !(D.meta && D.meta.isBB);
  if (isBetaflight && /^baroAlt$/i.test(k))
    return {
      dir: "steady",
      unit: "cm",
      txt: "Raw barometer altitude in Betaflight logs. The normalized BARO.Alt channel is shown in meters above its starting baseline.",
    };
  if (isBetaflightCsv && /^GPS_speed$/i.test(k))
    return {
      dir: "info",
      unit: "cm/s",
      txt: "This is the raw Betaflight CSV value. The normalized GPS.Spd channel is shown in m/s.",
    };
  if (isBetaflightCsv && /^GPS_altitude$/i.test(k))
    return {
      dir: "info",
      unit: "dm",
      txt: "Raw GPS altitude in the Betaflight CSV. The normalized GPS.Alt channel is shown in meters above sea level.",
    };
  const g = GUIDE.find((x) => x[0].test(k));
  return g
    ? // Select the matching value for this normal or fallback state.
      { dir: g[1], unit: g[2], txt: g[3] }
    : {
        dir: "info",
        unit: "",
        txt: "The numbers are in the log’s own unit. Compare the line with the average: spikes or steps that do not match what you did are worth a look.",
      };
}
// Run this describe helper and return or update the value used by the analyzer.

function describe(k, s) {
  const v = s.v,
    n = v.length,
    lo = arrMin(v),
    hi = arrMax(v),
    il = v.indexOf(lo),
    ih = v.indexOf(hi),
    av = /^GPS\.Spd$/i.test(k) ? speedStats(D.S[k]).average : mean(v),
    avgLabel = /^GPS\.Spd$/i.test(k) ? "time-weighted average" : "average";
  let bj = 1,
    bd = 0;

  for (let i = 1; i < n; i++) {
    const d = Math.abs(v[i] - v[i - 1]);
    // Apply this branch only when the analyzer state matches this case.

    if (d > bd) {
      bd = d;
      bj = i;
    }
  }
  const f =
      fdesc(k) ||
      // Select the matching value for this normal or fallback state.
      (/rssi|lq/i.test(k) ? "radio link strength, higher is better" : ""),
    u = fx;
  // Select the matching value for this normal or fallback state.
  let t = `<b>${k}</b>${f ? " (" + f + ")" : ""}: ranged from ${u(lo)} at ${fT(s.t[il])} to ${u(hi)} at ${fT(s.t[ih])}, ${avgLabel} ${u(av)}. The biggest sudden change was from ${u(v[bj - 1])} to ${u(v[bj])} at ${fT(s.t[bj])}.`;
  // Apply this branch only when the analyzer state matches this case.

  if (/rssi|lq/i.test(k) && hi > 0 && lo < hi * 0.5)
    t +=
      " The signal fell below half of its best value, which usually means distance, a blocked or badly placed antenna, or interference.";
  // Apply this branch only when the analyzer state matches this case.

  if (/volt/i.test(k) && hi - lo > hi * 0.15)
    t +=
      " A voltage swing above 15% usually means heavy load or a tired battery.";
  const g = guide(k);
  // Select the matching value for this normal or fallback state.
  t += `<br><b>How to read it:</b> ${g.unit ? "the side numbers are in " + g.unit + ". " : ""}<b>${DIRL[g.dir]}.</b> ${g.txt}`;
  return t;
}
checks.custom = () => {
  const ti = "Your channels",
    ks = [...new Set([...sel, ...qs])].filter((k) => D.S[k]).slice(0, 8);
  // Stop or fall back when the required data is empty.

  if (!ks.length) return NA(ti, "no matching channel was found.");
  const P = [],
    saw = [],
    ss = ks.map((k) => ds(D.S[k], 4000));
  // Run this callback for each matching item and update the current result or UI.
  ks.forEach((k, i) => {
    const g = guide(k),
      f = fdesc(k);
    P.push({
      name: k,
      ...ss[i],
      color: ["--c1", "--c2", "--c3"][i % 3],
      desc:
        // Select the matching value for this normal or fallback state.
        (f ? f + " · " : "") +
        DIRL[g.dir] +
        // Select the matching value for this normal or fallback state.
        (g.unit ? " · unit: " + g.unit : ""),
    });
    saw.push(describe(k, ss[i]));
  });

  for (let i = 0; i < Math.min(4, ks.length); i++)
    for (let j = i + 1; j < Math.min(4, ks.length); j++) {
      const r = pear(ss[i].v, align(ss[i], ss[j]).v);
      saw.push(
        // Select the matching value for this normal or fallback state.
        `${ks[i]} and ${ks[j]}: ${Math.abs(r) > 0.7 ? (r > 0 ? "move together" : "move in opposite directions") : Math.abs(r) > 0.4 ? "weakly related" : "not related"} (r = ${r.toFixed(2)})`,
      );
    }
  return T(
    "info",
    0,
    ti,
    "Every channel has its own graph and its own vertical scale, so lines never share an axis and cannot be mixed up. The graph title shows what the channel is, its unit, whether a higher or lower value is better, and its lowest, average and highest value.",
    saw,
    [],
    P,
    [],
  );
};
// Run this mxp helper and return or update the value used by the analyzer.

function mxp(a, z) {
  return ((a + 180) / 360) * 2 ** z * 256;
}
// Run this myp helper and return or update the value used by the analyzer.

function myp(a, z) {
  return (
    ((1 -
      Math.log(
        Math.tan((a * Math.PI) / 180) + 1 / Math.cos((a * Math.PI) / 180),
      ) /
        Math.PI) /
      2) *
    2 ** z *
    256
  );
}
// Draw or repaint the requested chart, map, or UI view.

function drawTri(g, img, A, B, C) {
  const [x0, y0] = A.s,
    [x1, y1] = B.s,
    [x2, y2] = C.s,
    u0 = A.u,
    v0 = A.v,
    u1 = B.u,
    v1 = B.v,
    u2 = C.u,
    v2 = C.v,
    d = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
  // Stop this branch when the required data or view is unavailable.

  if (!d) return;
  const a = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / d,
    c = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / d,
    e =
      (x0 * (u1 * v2 - u2 * v1) +
        x1 * (u2 * v0 - u0 * v2) +
        x2 * (u0 * v1 - u1 * v0)) /
      d,
    b = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / d,
    dd = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / d,
    f =
      (y0 * (u1 * v2 - u2 * v1) +
        y1 * (u2 * v0 - u0 * v2) +
        y2 * (u0 * v1 - u1 * v0)) /
      d;
  g.save();
  {
    const mx_ = (x0 + x1 + x2) / 3,
      my_ = (y0 + y1 + y2) / 3,
      // Run this ex_ helper and return or update the value used by the analyzer.
      ex_ = (x, y) => {
        const l = Math.hypot(x - mx_, y - my_) || 1,
          k = (l + 0.8) / l;
        return [mx_ + (x - mx_) * k, my_ + (y - my_) * k];
      };
    g.beginPath();
    g.moveTo(...ex_(x0, y0));
    g.lineTo(...ex_(x1, y1));
    g.lineTo(...ex_(x2, y2));
    g.closePath();
    g.clip();
  }
  g.transform(a, b, c, dd, e, f);
  g.drawImage(img, 0, 0);
  g.restore();
}

/* ---------- other firmwares: ArduPilot-style names ---------- */
// Run this bfAlias helper and return or update the value used by the analyzer.

function bfAlias(S, meta, rep, firmware) {
  const ks = Object.keys(S),
    R = rep || [],
    isBetaflightCsv =
      /Betaflight/i.test(firmware || "") && !(meta && meta.isBB),
    // Run this p95a helper and return or update the value used by the analyzer.
    p95a = (a) => {
      const s = a
        .slice(0, 5000)
        .map(Math.abs)
        .sort((x, y) => x - y);
      return s[Math.floor(s.length * 0.95)] || 0;
    },
    // Find and return the middle value from the supplied samples.
    meda = (a) => {
      const s = a
        .slice(0, 5000)
        .map(Math.abs)
        .sort((x, y) => x - y);
      return s[s.length >> 1] || 0;
    },
    // Run this al helper and return or update the value used by the analyzer.
    al = (n, re, fn) => {
      const k = ks.find((x) => re.test(x));
      // Stop this branch when the required data or view is unavailable.
      // Select the matching value for this normal or fallback state.

      if (k && !S[n]) S[n] = { t: S[k].t, v: fn ? fn(S[k].v, k) : S[k].v };
    };

  // 1. Battery Voltage: verify raw centivolts (÷100), decivolts (÷10), or already Volts
  al("BAT.Volt", /^vbatLatest|^vbat\b/i, (v) => {
    const m = meda(v);
    // Apply this branch only when the analyzer state matches this case.

    if (m > 650) {
      R.push("BAT.Volt: raw centivolts detected -> converted to Volts (÷100)");
      return v.map((x) => x / 100);
    }
    // Apply this branch only when the analyzer state matches this case.

    if (m > 65) {
      R.push("BAT.Volt: raw decivolts detected -> converted to Volts (÷10)");
      return v.map((x) => x / 10);
    }
    R.push("BAT.Volt: verified already in Volts (no scaling)");
    return v;
  });

  // 2. Battery Current: verify raw centiamps (÷100) or already Amps
  al("BAT.Curr", /^amperageLatest|^amperage\b/i, (v) => {
    const p = p95a(v);
    // Apply this branch only when the analyzer state matches this case.

    if (p > 300) {
      R.push("BAT.Curr: raw centiamps detected -> converted to Amps (÷100)");
      return v.map((x) => x / 100);
    }
    R.push("BAT.Curr: verified already in Amps (no scaling)");
    return v;
  });
  al("BAT.CurrTot", /^energyCumulative/i);

  // 3. Accelerometer: verify raw ADC counts (using acc_1G), G-units, or already m/s²
  const accK = [0, 1, 2].map((i) =>
    ks.find((x) =>
      new RegExp("^accSmooth\\[" + i + "\\]|^accADC\\[" + i + "\\]").test(x),
    ),
  );
  // Apply this branch only when the analyzer state matches this case.

  if (accK.every(Boolean)) {
    const n0 = Math.min(3000, S[accK[0]].v.length),
      mags = [];

    for (let i = 0; i < n0; i++)
      mags.push(Math.hypot(S[accK[0]].v[i], S[accK[1]].v[i], S[accK[2]].v[i]));
    const mG = meda(mags);
    let sc = 1;
    // Apply this branch only when the analyzer state matches this case.

    if (mG > 50) {
      const g1 =
        meta && meta.acc1G > 100
          ? meta.acc1G
          : [512, 1024, 2048, 4096].reduce((a, b) =>
              // Select the matching value for this normal or fallback state.
              Math.abs(b - mG) < Math.abs(a - mG) ? b : a,
            );
      sc = 9.80665 / g1;
      R.push(
        `IMU.Acc: raw ADC counts detected (1G=${g1}) -> converted to m/s²`,
      );
      // Try this next state after the earlier condition does not match.
    } else if (mG > 0.4 && mG < 3.0) {
      sc = 9.80665;
      R.push("IMU.Acc: G-units detected -> converted to m/s² (×9.80665)");
      // Use the fallback behavior when none of the earlier cases match.
    } else {
      R.push("IMU.Acc: verified already in m/s²");
    }

    for (let i = 0; i < 3; i++) {
      const x = "XYZ"[i],
        k = accK[i];
      S["IMU.Acc" + x] = {
        t: S[k].t,
        // Select the matching value for this normal or fallback state.
        v: sc === 1 ? S[k].v : S[k].v.map((v) => v * sc),
      };
    }
  }

  // 4. Gyro, Magnetometer, Rate Setpoints

  for (let i = 0; i < 3; i++) {
    const x = "XYZ"[i];
    al("GYR.Gyr" + x, new RegExp("^gyroADC\\[" + i + "\\]"));
    al("MAG.Mag" + x, new RegExp("^magADC\\[" + i + "\\]"));
    al("RATE." + "RPY"[i] + "Des", new RegExp("^setpoint\\[" + i + "\\]"));
  }

  // 5. Attitude: verify raw decidegrees (0.1°) vs already degrees
  const attK = [0, 1, 2].map((i) =>
    ks.find((x) => new RegExp("^attitude\\[" + i + "\\]").test(x)),
  );
  // Apply this branch only when the analyzer state matches this case.

  if (attK.some(Boolean)) {
    const mx = Math.max(...attK.filter(Boolean).map((k) => p95a(S[k].v)));
    // Select the matching value for this normal or fallback state.
    const sc = mx > 365 ? 0.1 : 1;
    R.push(
      sc !== 1
        ? // Select the matching value for this normal or fallback state.
          "ATT.Roll/Pitch/Yaw: raw decidegrees detected -> converted to degrees (÷10)"
        : "ATT.Roll/Pitch/Yaw: verified already in degrees",
    );
    // Run this callback for each matching item and update the current result or UI.
    ["Roll", "Pitch", "Yaw"].forEach((nm, i) => {
      // Apply this branch only when the analyzer state matches this case.

      if (attK[i])
        S["ATT." + nm] = {
          t: S[attK[i]].t,
          // Select the matching value for this normal or fallback state.
          v: sc === 1 ? S[attK[i]].v : S[attK[i]].v.map((v) => v * sc),
        };
    });
  }

  // 6. Motors, RC Sticks, Normalized Throttle (0.0-1.0)

  for (let i = 0; i < 8; i++) {
    al("RCOU.C" + (i + 1), new RegExp("^motor\\[" + i + "\\]"));
    // Apply this branch only when the analyzer state matches this case.

    if (i < 4) al("RCIN.C" + (i + 1), new RegExp("^rcCommand\\[" + i + "\\]"));
  }
  al("CTUN.ThO", /^rcCommand\[3\]/, (v) => {
    const p = p95a(v);
    // Apply this branch only when the analyzer state matches this case.

    if (p > 100) {
      R.push("CTUN.ThO: raw rcCommand[3] (1000-2000) -> normalized to 0.0-1.0");
      return v.map((x) => Math.max(0, Math.min(1, (x - 1000) / 1000)));
    }
    return v;
  });

  // 7. GPS Lat/Lng (raw deg*1e7 vs degrees), Speed (raw cm/s vs m/s), Altitude, Baro (raw cm vs m)
  al("GPS.Lat", /^GPS_coord\[0\]/, (v) => {
    // Apply this branch only when the analyzer state matches this case.

    if (meda(v) > 180) {
      R.push("GPS.Lat: raw deg×1e7 detected -> converted to decimal degrees");
      return v.map((x) => x / 1e7);
    }
    R.push("GPS.Lat: verified already in decimal degrees");
    return v;
  });
  al("GPS.Lng", /^GPS_coord\[1\]/, (v) => {
    // Apply this branch only when the analyzer state matches this case.

    if (meda(v) > 180) {
      R.push("GPS.Lng: raw deg×1e7 detected -> converted to decimal degrees");
      return v.map((x) => x / 1e7);
    }
    R.push("GPS.Lng: verified already in decimal degrees");
    return v;
  });
  al("GPS.Spd", /^GPS_speed/i, (v) => {
    if (isBetaflightCsv) {
      R.push("GPS.Spd: Betaflight CSV stores raw cm/s -> converted to m/s (÷100)");
      return v.map((x) => x / 100);
    }
    // Apply this branch only when the analyzer state matches this case.

    if (p95a(v) > 100) {
      R.push("GPS.Spd: raw cm/s detected -> converted to m/s (÷100)");
      return v.map((x) => x / 100);
    }
    R.push("GPS.Spd: verified already in m/s");
    return v;
  });
  al("GPS.Alt", /^GPS_altitude/i, (v) => {
    if (isBetaflightCsv) {
      R.push("GPS.Alt: Betaflight CSV stores raw decimeters -> converted to meters (÷10)");
      return v.map((x) => x / 10);
    }
    return v;
  });
  al("GPS.NSats", /^GPS_numSat/i);
  const hdopK = ks.find((k) => /^GPS_hdop$/i.test(k));
  if (hdopK && /INAV/i.test(firmware || "")) {
    const hdop = S[hdopK];
    S[hdopK] = { t: hdop.t, v: hdop.v.map((x) => x / 100) };
    R.push("GPS.HDop: INAV stores HDOP ×100 -> converted to HDOP (÷100)");
    if (!S["GPS.HDop"]) S["GPS.HDop"] = S[hdopK];
  }
  al("BARO.Alt", /^baroAlt/i, (v, k) => {
    // Apply this branch only when the analyzer state matches this case.

    if (
      (meta && meta.isBB) ||
      (isBetaflightCsv && /^baroAlt/i.test(k)) ||
      /\(cm\)/i.test(k) ||
      p95a(v) > 200
    ) {
      R.push("BARO.Alt: raw cm detected -> converted to meters (÷100)");
      return v.map((x) => x * 0.01);
    }
    R.push("BARO.Alt: verified already in meters");
    return v;
  });
  al("RSSI.RXRSSI", /^rssi/i);
  al("MODE.Mode", /^flightModeFlags/i);
}

/* ---------- meaning-based question engine ---------- */
const VOC =
  "distance travelled traveled covered kilometers meters metres altitude height highest speed fastest battery voltage current consumed capacity motor motors thrust compass vibration oscillation wobble crash landed landing failsafe modes duration minutes airborne satellites signal temperature throttle barometer interference sensor power module lipo vbat gyro accel imu ekf rssi radio".split(
    " ",
  );
// Run this lev helper and return or update the value used by the analyzer.

function lev(a, b) {
  const m = [...Array(b.length + 1).keys()];

  for (let i = 1; i <= a.length; i++) {
    let p = m[0];
    m[0] = i;

    for (let j = 1; j <= b.length; j++) {
      const t = m[j];
      m[j] = Math.min(
        m[j] + 1,
        m[j - 1] + 1,
        // Select the matching value for this normal or fallback state.
        p + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      p = t;
    }
  }
  return m[b.length];
}
// Run this fixq helper and return or update the value used by the analyzer.

const fixq = (q) =>
  q
    .toLowerCase()
    .replace(/[^a-z0-9:.\s_\[\]]/g, " ")
    .split(/\s+/)
    .map((w) => {
      // Continue only while enough samples or items are available.

      if (w.length < 5 || VOC.includes(w)) return w;
      return (
        VOC.find(
          (v) =>
            Math.abs(v.length - w.length) <= 2 &&
            // Choose the empty-data result or fallback for the current view.
            lev(w, v) <= (w.length > 7 ? 2 : 1),
        ) || w
      );
    })
    .join(" ");
const INT = [
  [
    "f_dist",
    /distance|how far|travel|covered|kilomet|\bkm\b|mileage|range|how many (km|met)/,
  ],
  [
    "f_dur",
    /how long|duration|flight time|airborne|in the air|how many min|total time|flew for|how much time|length of flight/,
  ],
  [
    "f_alt",
    /how hi|highest|max(imum)? (altitude|height)|ceiling|top height|climbed (to|up)|altitude reached|\balt\b|altitude|height/,
  ],
  [
    "f_spd",
    /how fast|top speed|max(imum)? speed|average speed|fastest|ground speed|\bspeed\b|velocity|kmh|km\/h/,
  ],
  [
    "f_bat",
    /how much (batter|power|energy|current|capacity)|(used|consum|drain|mah|watt).*(batter|power|energy|charge|capacity)|(batter|power|energy|charge|capacity).*(used|consum|drain|left|remain)|\bmah\b|batter.*(end|finish|land)/,
  ],
  [
    "batt",
    /\b0(\.0)?\s*v\b|zero volt|vbat|lipo|cell|sag|brown|volt|batter|current|\bamp|power (module|loss|sensor|supply|issue|problem)/,
  ],
  [
    "f_modes",
    /which mode|flight mode|mode change|modes used|what mode|\bmode\b|loiter|stabilize|althold|poshold|\bacro\b|\bangle\b|horizon|\brtl\b|return to (home|launch)|auto|guided/,
  ],
  [
    "f_home",
    /where.*(took off|take ?off|launch|start|land|home)|take ?off (point|position|place|location)|coordinates|latitude|longitude|lat.?long|home position|gps (location|position)/,
  ],
  [
    "f_crash",
    /crash|fell\b|falling|why.*(land|landed|disarm|stop|stopped|shut|died|dead|lost|fell|drop)|failsafe|fly ?away|lost control|flip(ped)?\b|what happened|went wrong|end of (the )?flight|last (seconds|minute)|how did (it|the flight) end/,
  ],
  [
    "f_health",
    /how was|good flight|healthy|anything wrong|any (problem|issue|fault)|summary|overall|everything ok|all good|status|review|is (it|the drone) ok|safe to fly|report|check (the )?flight/,
  ],
  [
    "f_when",
    // Select the matching value for this normal or fallback state.
    /\bat \d+:\d\d|\bat \d+(\.\d+)? ?(s|sec|seconds|min|minutes)\b|\bafter \d+ ?(s|sec|seconds|min)/,
  ],
  [
    "mag",
    /compass|\bmag\b|magnet|heading|yaw drift|toilet|circl(e|ing)|north|interference/,
  ],
  ["vib", /vibrat|\bvib\b|vibe|shak|jello|noise|clip|accel|\bimu\b/],
  [
    "osc",
    /wobbl|oscill|\bosc\b|unstable|twitch|jitter|tune|\bpid\b|bounce|shudder|propwash|gyro|rough/,
  ],
  [
    "motors",
    /motor|\besc\b|prop|desync|thrust|rpm|uneven|balance|more power|harder|which (side|corner)|hover|throttle|rcou|imbalance/,
  ],
  [
    "gps",
    /\bgps\b|satellite|\bsat|hdop|\bfix\b|gnss|position (hold|accur|drift)|drift/,
  ],
  [
    "alt",
    /altitude.*(drift|disagree|differ|jump|unstable|wrong)|baro|sink|height (loss|drop)|uncommanded (climb|descent)/,
  ],
  [
    "events",
    /error|warning|message|event|log says|\bekf\b|disarm|alert|fault|trigger/,
  ],
  [
    "scan",
    /anomal|spike|glitch|sensor (fail|problem|issue)|all param|all channel/,
  ],
];
let qmiss = false;
[
  "much",
  "many",
  "time",
  "long",
  "total",
  "start",
  "end",
  "take",
  "took",
  "went",
  "going",
  "happen",
  "happened",
  "during",
  "flew",
  "flying",
  "after",
  "before",
  "first",
  "last",
  "done",
  "does",
  "drones",
  "really",
  "between",
  "show",
  "distance",
  "travelled",
  "traveled",
  // Run this callback for each matching item and update the current result or UI.
].forEach((w) => STOP.add(w));
delete SYN.speed;
// Run this pick helper and return or update the value used by the analyzer.

function pick(q) {
  const t = fixq(q);
  let ids = [];
  // Run this callback for each matching item and update the current result or UI.
  INT.forEach(([id, re]) => {
    // Apply this branch only when the analyzer state matches this case.

    if (re.test(t) && !ids.includes(id)) ids.push(id);
  });
  qs = qfind(t);
  qmiss = false;
  // Continue only while enough samples or items are available.

  if (qs.length || sel.size) ids.push("custom");
  // Stop or fall back when the required data is empty.

  if (!ids.length) {
    ids.push("f_health");
    qmiss = true;
  }
  // Apply this branch only when the analyzer state matches this case.

  if (ids.includes("f_when")) ids = ids.filter((x) => x !== "f_crash");
  ids.sort((a, b) => (b[1] === "_") - (a[1] === "_"));
  return ids.slice(0, 4);
}
// Run this fkm helper and return or update the value used by the analyzer.

const fkm = (m) =>
    m >= 1000
      ? `${(m / 1000).toFixed(2)} km (${(m / 1609.34).toFixed(2)} miles)`
      : `${m.toFixed(1)} m`,
  // Run this fdur helper and return or update the value used by the analyzer.
  fdur = (s) => {
    const m = Math.floor(s / 60);
    // Select the matching value for this normal or fallback state.
    return m ? m + " min " + Math.round(s % 60) + " s" : Math.round(s) + " s";
  };
// Measure and return position or distance details from the flight path.

function pathStats() {
  const P = track(30000);
  // Skip missing or invalid values so they do not distort the analysis.

  if (!P || P.t.length < 5) return null;
  const n = P.t.length,
    // Run this sm helper and return or update the value used by the analyzer.
    sm = (a) =>
      a.map((_, i) => {
        if (i === 0 || i === n - 1) return a[i];
        let s = 0,
          c = 0;

        for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) {
          s += a[j];
          c++;
        }
        return s / c;
      }),
    e = sm(P.e),
    nn = sm(P.n),
    cum = [0];
  let d = 0;

  for (let i = 1; i < n; i++) {
    const h = Math.hypot(e[i] - e[i - 1], nn[i] - nn[i - 1]);
    // Select the matching value for this normal or fallback state.
    d += h > 0.15 ? h : 0;
    cum.push(d);
  }
  const far = e.map((x, i) => Math.hypot(x, nn[i]));
  // Select the matching value for this normal or fallback state.
  return { P, d, cum, far, mxd: far.reduce((a, b) => (b > a ? b : a), 0) };
}
// Run this spdSeries helper and return or update the value used by the analyzer.

function spdSeries() {
  const sp = pickS(SPD);
  // Apply this branch only when the analyzer state matches this case.

  if (sp) return { t: sp.s.t, v: sp.s.v.map((x) => x * sp.sc) };
  const S = pathStats();
  // Skip missing or invalid values so they do not distort the analysis.

  if (!S) return null;
  const { P } = S;
  return {
    t: P.t,
    v: P.t.map((_, i) =>
      i
        ? Math.hypot(P.e[i] - P.e[i - 1], P.n[i] - P.n[i - 1]) /
          Math.max(0.05, P.t[i] - P.t[i - 1])
        : 0,
    ),
  };
}

function speedStats(s, intervalValues = false) {
  let distance = 0,
    duration = 0,
    movingDistance = 0,
    movingDuration = 0;

  for (let i = 1; i < s.t.length; i++) {
    const dt = s.t[i] - s.t[i - 1],
      v0 = s.v[i - 1],
      v1 = s.v[i];
    if (!(dt > 0) || !Number.isFinite(v0) || !Number.isFinite(v1)) continue;

    distance += (intervalValues ? v1 : (v0 + v1) / 2) * dt;
    duration += dt;

    if (intervalValues) {
      if (v1 > 1) {
        movingDistance += v1 * dt;
        movingDuration += dt;
      }
    } else if (v0 > 1 && v1 > 1) {
      movingDistance += ((v0 + v1) / 2) * dt;
      movingDuration += dt;
    } else if (v0 <= 1 && v1 > 1) {
      const activeDuration = (dt * (v1 - 1)) / (v1 - v0);
      movingDistance += ((1 + v1) / 2) * activeDuration;
      movingDuration += activeDuration;
    } else if (v0 > 1 && v1 <= 1) {
      const activeDuration = (dt * (v0 - 1)) / (v0 - v1);
      movingDistance += ((v0 + 1) / 2) * activeDuration;
      movingDuration += activeDuration;
    }
  }

  return {
    distance,
    duration,
    average: duration ? distance / duration : 0,
    movingAverage: movingDuration ? movingDistance / movingDuration : 0,
    movingDuration,
  };
}

// Run this batUsed helper and return or update the value used by the analyzer.

function batUsed() {
  const c = G(/^BAT\.CurrTot$/);
  // Apply this branch only when the analyzer state matches this case.

  if (c) return Math.max(0, c.v.at(-1) - c.v[0]);
  const cg = G(CUR);
  // Apply this branch only when the analyzer state matches this case.

  if (!cg) return 0;
  let s = 0;

  for (let i = 1; i < cg.t.length; i++) s += cg.v[i] * (cg.t[i] - cg.t[i - 1]);
  return s / 3.6;
}
const BATV = /^BAT\.Volt$|vbatLatest|^vbat|voltage_v$/i;
checks.f_dist = () => {
  const ti = "Distance travelled",
    S = pathStats(),
    sp = spdSeries();
  // Stop this branch when the required data or view is unavailable.

  if (!S && !sp)
    return NA(
      ti,
      "this log has no GPS position or speed, so distance can’t be worked out.",
    );
  let d2 = 0;
  // Apply this branch only when the analyzer state matches this case.

  if (sp)
    for (let i = 1; i < sp.t.length; i++)
      d2 += sp.v[i] * (sp.t[i] - sp.t[i - 1]);
  // Stop this branch when the required data or view is unavailable.

  if (!S)
    return T(
      "info",
      0,
      ti,
      `The drone travelled about ${fkm(d2)}, worked out from its logged speed multiplied by time (no GPS positions were logged).`,
      ["Method: speed × time added up over every logged sample."],
      [],
      [{ name: "Ground speed (m/s)", ...ds(sp, 6000), color: "--c1" }],
    );
  const saw = [
    `Method: I joined every GPS position in order, smoothed the GPS jitter, and added up the straight-line steps (${S.P.t.length} positions).`,
    `The farthest point from the take-off position was ${fkm(S.mxd)} away.`,
  ];
  // Apply this branch only when the analyzer state matches this case.

  if (sp)
    saw.push(
      Math.abs(d2 - S.d) > 0.15 * S.d
        ? // Select the matching value for this normal or fallback state.
          `Cross-check: speed × time gives ${fkm(d2)}, which differs from the GPS path, so treat the figure as approximate.`
        : `Cross-check: speed × time gives ${fkm(d2)}, which agrees.`,
    );
  return T(
    "info",
    0,
    ti,
    `The drone travelled about ${fkm(S.d)} in ${fdur(D.dur)} of logged flight, and the farthest it got from where it started was ${fkm(S.mxd)}.`,
    saw,
    [],
    [
      {
        name: "Distance travelled so far (m)",
        t: S.P.t,
        v: S.cum,
        color: "--c1",
        desc: "grows each time the drone moves",
      },
      {
        name: "Distance from the start point (m)",
        t: S.P.t,
        v: S.far,
        color: "--c2",
        desc: "straight-line distance back to where it started",
      },
    ],
  );
};
checks.f_dur = () => {
  const ti = "Flight time",
    A = altSrc(),
    h = A.baro || A.gps;
  let air = 0;
  // Apply this branch only when the analyzer state matches this case.

  if (h)
    for (let i = 1; i < h.t.length; i++)
      // Handle this AI or Ollama state without changing the chat flow.

      if (h.v[i] > 1) air += h.t[i] - h.t[i - 1];
  const ms = D.modeSegs || [];
  const px4Armed =
    /PX4/i.test(D.fw) && D.S["vehicle_status.arming_state"]
      ? armedFlightDur()
      : null;
  return T(
    "info",
    0,
    ti,
    px4Armed && px4Armed.armed
      ? `PX4 recorded ${fdur(px4Armed.dur)} in the armed state. The complete log spans ${fdur(D.dur)}.`
      : `The log covers ${fdur(D.dur)}${h && air > 5 ? `, and the recorded height was more than 1 m above its starting value for about ${fdur(air)}` : ""}.`,
    [
      px4Armed && px4Armed.armed
        ? "Armed time is measured from the recorded PX4 arming-state transitions; log span is the last timestamp minus the first timestamp."
        : "Method: last timestamp minus first timestamp in the log.",
      ...(h && air > 5
        ? [
            "Airborne time is the time spent more than 1 m above the starting height.",
          ]
        : []),
      ...(ms.length
        ? [
            "Modes: " +
              Object.entries(
                ms.reduce(
                  (a, m) => ((a[m.n] = (a[m.n] || 0) + m.t1 - m.t0), a),
                  {},
                ),
              )
                .sort((x, y) => y[1] - x[1])
                .map(([n, v]) => n + " " + fModeDur(v))
                .join(", ") +
              ".",
          ]
        : []),
    ],
    [],
    // Select the matching value for this normal or fallback state.
    h ? [{ name: "Height above start (m)", ...h, color: "--c1" }] : [],
  );
};
checks.f_alt = () => {
  const ti = "Altitude reached",
    A = altSrc();
  // Validate the geographic sample before it affects distance or map calculations.

  if (!A.baro && !A.gps)
    return NA(ti, "this log has no barometer or GPS height.");
  // Run this mk helper and return or update the value used by the analyzer.
  const mk = (o) => {
      const m = arrMax(o.v);
      return [m, o.t[o.v.indexOf(m)]];
    },
    b = A.baro && mk(A.baro),
    g = A.gps && mk(A.gps);
  const say =
    b && g
      ? `The drone climbed to about ${b[0].toFixed(1)} m above the take-off point (barometer, at ${fT(b[1])}); GPS height says ${g[0].toFixed(1)} m.`
      : // Select the matching value for this normal or fallback state.
        `The drone climbed to about ${(b || g)[0].toFixed(1)} m above the take-off point (${b ? "barometer" : "GPS"}, at ${fT((b || g)[1])}).`;
  return T(
    "info",
    0,
    ti,
    say,
    [
      "Method: highest height value minus the height at the start of the log.",
      ...(b && g && Math.abs(b[0] - g[0]) > 5
        ? [
            `Barometer and GPS differ by ${Math.abs(b[0] - g[0]).toFixed(1)} m. Ask “did the barometer and GPS disagree?” for details.`,
          ]
        : []),
    ],
    [],
    [
      A.baro && {
        name: "Altitude: barometer (m above start)",
        ...A.baro,
        color: "--c1",
      },
      A.gps && {
        name: "Altitude: GPS (m above start)",
        ...A.gps,
        color: "--c2",
      },
    ].filter(Boolean),
  );
};
checks.f_spd = () => {
  const ti = "Speed",
    sp = spdSeries();
  // Validate the geographic sample before it affects distance or map calculations.

  if (!sp) return NA(ti, "this log has no GPS speed or position.");
  const s = ds(sp, 6000),
    stats = speedStats(sp, !pickS(SPD)),
    mx = arrMax(sp.v),
    tm = sp.t[sp.v.indexOf(mx)];
  return T(
    "info",
    0,
    ti,
    // Choose the empty-data result or fallback for the current view.
    `The top ground speed was ${mx.toFixed(2)} m/s (${(mx * 3.6).toFixed(1)} km/h) at ${fT(tm)}${stats.movingDuration ? `, and the time-weighted average while above 1 m/s was ${(Math.round((stats.movingAverage + Number.EPSILON) * 10) / 10).toFixed(1)} m/s (${(stats.movingAverage * 3.6).toFixed(1)} km/h)` : ""}.`,
    [
      "Method: " +
        (pickS(SPD)
          ? "the GPS ground speed recorded in the log."
          : "speed worked out from GPS position changes between samples."),
    ],
    [],
    [{ name: "Ground speed (m/s)", ...s, color: "--c3" }],
  );
};
checks.f_bat = () => {
  const ti = "Battery use",
    vg = G(BATV),
    cg = G(CUR);
  // Apply this check because the battery or power sample affects the result.

  if (!vg && !cg) return NA(ti, "this log has no battery data.");
  const mah = batUsed(),
    saw = [],
    P = [];
  let say = "";
  // Apply this branch only when the analyzer state matches this case.

  if (vg) {
    const s = ds(vg, 6000),
      vmax = arrMax(s.v);
    // Apply this branch only when the analyzer state matches this case.

    if (vmax < 0.5) {
      say =
        "Battery voltage reads 0.0 V for the entire flight. This means the flight controller received no voltage signal—caused by the Power Module / VBAT voltage sensor (voltage divider) or FC ADC input pin being disconnected, damaged, or disabled/misconfigured in firmware (not an empty battery).";
      saw.push(
        "Sensor affected: Power Module / ESC VBAT voltage divider and FC VBAT ADC pin.",
        "Why affected: broken/unplugged VBAT sense wire, damaged divider/ADC pin, or wrong BATT_MONITOR/BATT_VOLT_PIN (ArduPilot), BAT1_SOURCE/BAT1_V_CHANNEL (PX4), or VBAT ADC setting (Betaflight/INAV).",
      );
      // Use the fallback behavior when none of the earlier cases match.
    } else {
      const v0 = s.v[0],
        vm = arrMin(s.v),
        tm = s.t[s.v.indexOf(vm)],
        ve = s.v.at(-1);
      say = `Recorded pack voltage was ${v0.toFixed(2)} V at the first sample, ${vm.toFixed(2)} V at its minimum (${fT(tm)}), and ${ve.toFixed(2)} V at the last sample.`;
      saw.push(
        "Cell count is not established by this voltage trace; per-cell voltage and cell-level battery condition are unavailable.",
      );
    }
    P.push({ name: "Battery voltage (V)", ...s, color: "--c1" });
  }
  // Apply this branch only when the analyzer state matches this case.

  if (cg) {
    const s = ds(cg, 6000);
    let currentIntegral = 0,
      currentDuration = 0;
    for (let i = 1; i < cg.t.length; i++) {
      const dt = cg.t[i] - cg.t[i - 1];
      if (!(dt > 0)) continue;
      currentIntegral += ((cg.v[i - 1] + cg.v[i]) / 2) * dt;
      currentDuration += dt;
    }
    const averageCurrent = currentDuration
      ? currentIntegral / currentDuration
      : mean(cg.v);
    P.push({ name: "Current (A)", ...s, color: "--c2" });
    saw.push(
      `Peak current ${arrMax(cg.v).toFixed(2)} A; time-weighted average ${averageCurrent.toFixed(2)} A.`,
    );
  }
  // Apply this branch only when the analyzer state matches this case.

  if (mah > 0) {
    say = `Recorded capacity use was ${mah.toFixed(1)} mAh. ` + say;
    saw.push(
      G(/^BAT\.CurrTot$/)
        ? "Used capacity is the consumed-mAh value from the log."
        : "Used capacity is the current added up over time (A × s ÷ 3.6).",
    );
  }
  return T("info", 0, ti, say || "Only current was logged.", saw, [], P);
};
checks.f_modes = () => {
  const ti = "Flight modes",
    ms = D.modeSegs || [];
  // Stop or fall back when the required data is empty.

  if (!ms.length)
    return NA(
      ti,
      "this log type does not record flight modes (Betaflight logs usually don’t).",
    );
  const a = {};
  // Run this callback for each matching item and update the current result or UI.
  ms.forEach((m) => (a[m.n] = (a[m.n] || 0) + m.t1 - m.t0));
  const l = Object.entries(a).sort((x, y) => y[1] - x[1]),
    k = Object.keys(D.S).find((x) =>
      /^MODE\.Mode$|^flightModeFlags$|vehicle_status\.nav_state$|^navState$/i.test(
        x,
      ),
    );
  return T(
    "info",
    0,
    ti,
    // Choose the empty-data result or fallback for the current view.
    `You flew in ${l.length} mode${l.length > 1 ? "s" : ""}: ${l.map(([n, v]) => n + " for " + fModeDur(v) + " (" + Math.round((v / D.dur) * 100) + "%)").join(", ")}. The mode changed ${ms.length - 1} time${ms.length === 2 ? "" : "s"}.`,
    ms.map((m) => `${fT(m.t0)} to ${fT(m.t1)}: ${m.n}`),
    [],
    [
      {
        name: "Flight mode (number)",
        ...ds(D.S[k], 4000),
        color: "--c1",
        desc: "a step graph: each level is one flight mode, also shown by the colored bands",
      },
    ],
  );
};
checks.f_home = () => {
  const ti = "Take-off and landing position",
    P = track(3000);
  // Validate the geographic sample before it affects distance or map calculations.

  if (!P || !P.geo) return NA(ti, "this log has no GPS coordinates.");
  const g = P.geo,
    i = P.t.length - 1,
    la = g.la + P.n[i] / 111320,
    lo = g.lo + P.e[i] / (111320 * Math.cos((g.la * Math.PI) / 180)),
    dd = Math.hypot(P.e[i], P.n[i]),
    // Run this lk helper and return or update the value used by the analyzer.
    lk = (a, b) =>
      `<a href="https://www.google.com/maps/@${a},${b},19z/data=!3m1!1e3" target="_blank" rel="noopener">open in Google Maps satellite</a>`;
  return T(
    "info",
    0,
    ti,
    // Select the matching value for this normal or fallback state.
    `The first GPS fix, which is the take-off area, was at latitude ${g.la.toFixed(7)}, longitude ${g.lo.toFixed(7)}. The last position in the log was ${dd < 3 ? "back at the same spot" : fkm(dd) + " away"}, at ${la.toFixed(7)}, ${lo.toFixed(7)}.`,
    [
      `Take-off: ${lk(g.la, g.lo)}`,
      `Last position: ${lk(la, lo)}`,
      "Coordinates are in degrees with the full precision stored in the log.",
    ],
    [],
    [],
  );
};
checks.f_crash = () => {
  const ti = "How the flight ended",
    T1 = D.dur,
    w = Math.min(30, T1 / 4),
    A = altSrc(),
    h = A.baro || A.gps,
    vg = G(BATV),
    ms = D.modeSegs || [],
    // Run this msg helper and return or update the value used by the analyzer.
    msg = (D.msgs || []).filter((m) => m.t >= T1 - 90).slice(-6),
    why = [],
    saw = [],
    P = [];
  let say =
    `The log ends at ${fT(T1)}` +
    // Choose the empty-data result or fallback for the current view.
    (ms.length ? `; the last recorded mode sample was ${ms.at(-1).n}` : "") +
    ". ";
  // Apply this branch only when the analyzer state matches this case.

  if (h) {
    const e = h.t.map((t, i) => i).filter((i) => h.t[i] >= T1 - w),
      a0 = h.v[e[0]],
      a1 = h.v.at(-1);
    let dm = 0;

    for (let k = 1; k < e.length; k++) {
      const r =
        (h.v[e[k]] - h.v[e[k - 1]]) / Math.max(0.05, h.t[e[k]] - h.t[e[k - 1]]);
      // Apply this branch only when the analyzer state matches this case.

      if (r < dm) dm = r;
    }
    say += `In the last ${w.toFixed(1)} seconds the recorded height went from ${a0.toFixed(1)} m to ${a1.toFixed(1)} m; the steepest sampled descent was ${(-dm).toFixed(1)} m/s. `;
    P.push({ name: "Height above start (m)", ...h, color: "--c1" });
  }
  // Apply this branch only when the analyzer state matches this case.

  if (vg) {
    const s = ds(vg, 6000),
      ve = s.v.at(-1);
    say += `The last recorded pack voltage was ${ve.toFixed(2)} V; cell count is not established by the voltage trace. `;
    P.push({ name: "Battery voltage (V)", ...s, color: "--c2" });
  }
  // Run this callback for each matching item and update the current result or UI.
  msg.forEach((m) => {
    saw.push(`${fT(m.t)}  ${m.s}`);
    // Validate the geographic sample before it affects distance or map calculations.

    if (/fail|ekf|crash|lost|critical|bad|batter|gps|compass/i.test(m.s))
      why.push([3, `The flight controller itself reported: “${m.s}”.`]);
  });
  why.sort((a, b) => b[0] - a[0]);
  say += why.length
    ? // Select the matching value for this normal or fallback state.
      `Most likely reason: ${why[0][1]}`
    : "No clear fault is recorded in the available final samples; the cause cannot be determined from this log alone.";
  saw.push(
    "A log alone cannot prove what caused a crash. This is the most likely reading of the last seconds of data.",
  );
  // Run this callback for each matching item and update the current result or UI.
  why.slice(1).forEach((x) => saw.push("Also possible: " + x[1]));
  return T("info", 0, ti, say, saw, [], P, [[T1 - w, T1]]);
};
checks.f_health = () => {
  const ti = "Overall flight health",
    R = Object.keys(names)
      .map((i) => {
        try {
          return [i, checks[i]()];
        } catch (e) {
          return null;
        }
      })
      .filter(Boolean),
    bad = R.filter(([, r]) => r.v === "bad" || r.v === "warn"),
    ok = R.filter(([, r]) => r.v === "ok");
  const say =
    (qmiss
      ? 'Built-in mode matched an overall flight check (turn ON "Use the AI agent" above for free-form natural-language Q&A). '
      : "") +
    (bad.length
      ? // Choose the empty-data result or fallback for the current view.
        `${ok.length} of ${R.length} areas look fine, and ${bad.length} need${bad.length === 1 ? "s" : ""} attention: ${bad.map(([, r]) => r.title).join(", ")}.`
      : R.some(([, r]) => r.v === "info")
        ? `${ok.length} area${ok.length === 1 ? "" : "s"} look fine; ${R.filter(([, r]) => r.v === "info").length} have recorded values but not enough evidence for a health rating.`
        : `Every area I could check looks fine (${ok.length} of ${R.length}).`);
  return T(
    // Choose the empty-data result or fallback for the current view.
    bad.length ? "warn" : "ok",
    0,
    ti,
    say,
    [
      ...R.filter(([, r]) => r.v !== "na").map(
        ([, r]) => `<b>${r.title}</b>: ${LBL[r.v]}. ${r.say}`,
      ),
      ...(qmiss
        ? [
            "For open-ended questions beyond these topics, use “Copy summary for Claude” below. It sends your question together with these computed facts to Claude, which can answer in free text.",
          ]
        : []),
    ],
    [],
    [],
  );
};
let _lastQ = "";
checks.f_when = () => {
  const ti = "What was happening then",
    // Select the matching value for this normal or fallback state.
    q = fixq(_lastQ || ($("#q") ? $("#q").value : ""));
  let t = null,
    m = q.match(/(\d+):(\d{2})/);
  // Apply this branch only when the analyzer state matches this case.

  if (m) t = +m[1] * 60 + +m[2];
  // Handle this alternate state after the earlier condition did not match.
  // Select the matching value for this normal or fallback state.
  else if ((m = q.match(/(\d+(?:\.\d+)?)\s*(min|minutes)/))) t = +m[1] * 60;
  // Handle this alternate state after the earlier condition did not match.
  // Select the matching value for this normal or fallback state.
  else if ((m = q.match(/(\d+(?:\.\d+)?)\s*(s|sec|seconds)/))) t = +m[1];
  // Skip missing or invalid values so they do not distort the analysis.

  if (t == null || t > D.dur + 1)
    return NA(
      ti,
      t == null
        ? // Select the matching value for this normal or fallback state.
          "I couldn’t read a time from your question. Try “what happened at 2:30?”."
        : `the log is only ${fT(D.dur)} long.`,
    );
  // Run this at helper and return or update the value used by the analyzer.
  const at = (re) => {
      const s = G(re);
      // Choose the empty-data result or fallback for the current view.
      return s ? s.v[Math.min(s.t.length - 1, bs(s.t, t))] : null;
    },
    // Run this md helper and return or update the value used by the analyzer.
    md = (D.modeSegs || []).find((x) => t >= x.t0 && t <= x.t1),
    A = altSrc(),
    ha = A.baro || A.gps,
    // Choose the empty-data result or fallback for the current view.
    hv = ha ? ha.v[Math.min(ha.t.length - 1, bs(ha.t, t))] : null,
    sv = at(/^GPS\.Spd$/),
    V = at(BATV),
    C = at(CUR),
    th = at(THR),
    ns = at(/^GPS\.NSats$|GPS_numSat/),
    rs = at(/rssi/i);
  const parts = [
      md && `in ${md.n} mode`,
      hv != null && `${hv.toFixed(0)} m above the start`,
      sv != null && `moving at ${sv.toFixed(1)} m/s`,
      V != null && `with the battery at ${V.toFixed(1)} V`,
    ].filter(Boolean),
    // Run this ev helper and return or update the value used by the analyzer.
    ev = (D.msgs || []).filter((x) => Math.abs(x.t - t) <= 15);
  return T(
    "info",
    0,
    ti,
    // Choose the empty-data result or fallback for the current view.
    `At ${fT(t)} the drone was ${parts.length ? parts.join(", ") : "flying (few values were logged)"}.`,
    [
      // Select the matching value for this normal or fallback state.
      ...(C != null ? ["Current: " + C.toFixed(1) + " A"] : []),
      // Select the matching value for this normal or fallback state.
      ...(th != null ? ["Throttle or motor output: " + fx(th)] : []),
      // Select the matching value for this normal or fallback state.
      ...(ns != null ? ["Satellites: " + ns] : []),
      // Select the matching value for this normal or fallback state.
      ...(rs != null ? ["Radio signal: " + fx(rs)] : []),
      ...ev.map((x) => `Message at ${fT(x.t)}: ${x.s}`),
      "The red band on the graphs marks 10 seconds either side of that moment.",
    ],
    [],
    // Select the matching value for this normal or fallback state.
    ha ? [{ name: "Height above start (m)", ...ha, color: "--c1" }] : [],
    [[t - 10, t + 10]],
  );
};
// Run this logStartRealTime helper and return or update the value used by the analyzer.

function logStartRealTime() {
  // Skip missing or invalid values so they do not distort the analysis.

  if (!D) return null;
  // 1. ArduPilot GPS week + milliseconds
  const wk = G(/^GPS\.GWk$/i),
    ms = G(/^GPS\.GMS$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (wk && ms) {
    for (let i = 0; i < wk.v.length; i++) {
      // Apply this branch only when the analyzer state matches this case.

      if (wk.v[i] > 1000 && ms.v[i] > 0) {
        const utcMs =
          Date.UTC(1980, 0, 6) +
          wk.v[i] * 604800000 +
          ms.v[i] -
          18000 -
          wk.t[i] * 1000;
        return { d: new Date(utcMs), src: "GPS" };
      }
    }
  }
  // 2. PX4 time_utc_usec
  const utc = G(/time_utc_usec$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (utc) {
    for (let i = 0; i < utc.v.length; i++) {
      // Apply this branch only when the analyzer state matches this case.

      if (utc.v[i] > 1e14)
        return { d: new Date(utc.v[i] / 1000 - utc.t[i] * 1000), src: "GPS" };
    }
  }
  // 3. Betaflight / INAV Blackbox header
  // Check the sample timing before adding or comparing the record.

  if (D.meta && D.meta.startTime) {
    const dt = new Date(D.meta.startTime);
    // Skip missing or invalid values so they do not distort the analysis.

    if (!isNaN(dt.getTime())) return { d: dt, src: "Log" };
  }
  // 4. Fallback: file timestamp
  // Validate or handle the selected file or attachment before continuing.

  if (D.fileModified) return { d: new Date(D.fileModified), src: "File" };
  return null;
}
// Run this armingTime helper and return or update the value used by the analyzer.

const armingTimes = new WeakMap();
function armingTime() {
  // Skip missing or invalid values so they do not distort the analysis.

  if (!D) return null;
  if (armingTimes.has(D)) return armingTimes.get(D);
  const remember = (time) => {
    armingTimes.set(D, time);
    return time;
  };
  // 1. ArduPilot EV.Id === 10 (ARMED)
  const ev = G(/^EV\.Id$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (ev) {
    const i = ev.v.findIndex((x) => Math.round(x) === 10);
    // Apply this branch only when the analyzer state matches this case.

    if (i >= 0) return remember(ev.t[i]);
  }
  // 2. Log messages ("Armed")
  // Apply this branch only when the analyzer state matches this case.

  if (D.msgs) {
    const m = D.msgs.find(
      (x) => /\barmed\b/i.test(x.s) && !/disarm|prearm/i.test(x.s),
    );
    // Skip missing or invalid values so they do not distort the analysis.

    if (m && isFinite(m.t)) return remember(Math.max(0, m.t));
  }
  // 3. Betaflight / INAV ARM mode bit
  const modeFlags = G(/^flightModeFlags$/i);
  if (modeFlags && /Betaflight|INAV/i.test(D.fw)) {
    const i = modeFlags.v.findIndex((value) => (Math.round(value) & 1) === 1);
    if (i >= 0) return remember(modeFlags.t[i]);
  }
  // 4. PX4 / ArduPilot armed flag channel
  const af = G(/actuator_armed\.armed$|^STAT\.Armed$|^ARM\.Armed$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (af) {
    const i = af.v.findIndex((x) => x >= 1);
    // Apply this branch only when the analyzer state matches this case.

    if (i >= 0) return remember(af.t[i]);
  }
  // 5. PX4 nav arming_state === 2
  const vs = G(/vehicle_status\.arming_state$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (vs) {
    const i = vs.v.findIndex((x) => Math.round(x) === 2);
    // Apply this branch only when the analyzer state matches this case.

    if (i >= 0) return remember(vs.t[i]);
  }
  // 6. Fallback: throttle or motor spin-up
  const th = G(/^CTUN\.ThO$|rcCommand\[3\]/i);
  // Apply this branch only when the analyzer state matches this case.

  if (th) {
    const i = th.v.findIndex((x) => (x > 0.08 && x <= 1.5) || x > 1080);
    // Apply this branch only when the analyzer state matches this case.

    if (i >= 0) return remember(th.t[i]);
  }
  const m1 = G(/^RCOU\.C1$|^motor\[0\]/i);
  // Apply this branch only when the analyzer state matches this case.

  if (m1) {
    const lo = arrMin(m1.v),
      hi = arrMax(m1.v);
    // Apply this branch only when the analyzer state matches this case.

    if (hi - lo > 80) {
      const i = m1.v.findIndex((x) => x > lo + (hi - lo) * 0.12);
      // Apply this branch only when the analyzer state matches this case.

      if (i >= 0) return remember(m1.t[i]);
    }
  }
  return remember(null);
}
// Run this disarmingTime helper and return or update the value used by the analyzer.

function disarmingTime(at) {
  // Skip missing or invalid values so they do not distort the analysis.

  if (!D) return null;
  // Select the matching value for this normal or fallback state.
  const tStart = at != null ? at : 0;
  // 1. ArduPilot EV.Id === 11 (DISARMED)
  const ev = G(/^EV\.Id$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (ev) {
    for (let i = ev.v.length - 1; i >= 0; i--)
      // Apply this branch only when the analyzer state matches this case.

      if (Math.round(ev.v[i]) === 11 && ev.t[i] > tStart) return ev.t[i];
  }
  // 2. Log messages ("Disarmed")
  // Apply this branch only when the analyzer state matches this case.

  if (D.msgs) {
    for (let i = D.msgs.length - 1; i >= 0; i--) {
      const m = D.msgs[i];
      // Skip missing or invalid values so they do not distort the analysis.

      if (/\bdisarm/i.test(m.s) && isFinite(m.t) && m.t > tStart) return m.t;
    }
  }
  // 3. PX4 / ArduPilot armed flag channel
  const af = G(/actuator_armed\.armed$|^STAT\.Armed$|^ARM\.Armed$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (af) {
    for (let i = af.v.length - 1; i >= 0; i--)
      // Apply this branch only when the analyzer state matches this case.

      if (af.v[i] >= 1 && af.t[i] > tStart) return af.t[i];
  }
  // 4. PX4 arming_state === 2
  const vs = G(/vehicle_status\.arming_state$/i);
  // Apply this branch only when the analyzer state matches this case.

  if (vs) {
    for (let i = vs.v.length - 1; i >= 0; i--)
      // Apply this branch only when the analyzer state matches this case.

      if (Math.round(vs.v[i]) === 2 && vs.t[i] > tStart) return vs.t[i];
  }
  return D.dur;
}
// Find and return the middle value from the supplied samples.

function armedFlightDur() {
  // Stop this branch when the required data or view is unavailable.

  if (!D) return { dur: 0, t0: 0, t1: 0, armed: false };
  const t0 = armingTime();
  // Skip missing or invalid values so they do not distort the analysis.

  if (t0 == null) return { dur: D.dur, t0: 0, t1: D.dur, armed: false };
  const t1 = disarmingTime(t0) ?? D.dur;
  const dur = Math.max(0, t1 - t0);
  // Select the matching enabled or disabled UI value.
  return { dur: dur > 0 ? dur : Math.max(0, D.dur - t0), t0, t1, armed: true };
}
// Run this fmtClock helper and return or update the value used by the analyzer.

function fmtClock(d) {
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}
// Run this ribbon helper and return or update the value used by the analyzer.

function ribbon() {
  const rb = $("#rib");
  // Apply this branch only when the analyzer state matches this case.

  if (!rb) return;
  const px4Flight =
    /PX4/i.test(D.fw) && D.S["vehicle_status.arming_state"]
      ? armedFlightDur()
      : null;
  const it = [
    [
      px4Flight && px4Flight.armed ? "Armed time" : "Recorded time",
      fdur(px4Flight && px4Flight.armed ? px4Flight.dur : D.dur),
    ],
  ];
  if (px4Flight && px4Flight.armed) it.push(["Log span", fdur(D.dur)]);
  const rt = logStartRealTime();
  // Apply this branch only when the analyzer state matches this case.

  if (rt) it.push(["Log started (" + rt.src + ")", fmtClock(rt.d)]);
  const at = armingTime();
  // Skip missing or invalid values so they do not distort the analysis.

  if (at != null)
    it.push([
      "Arming time",
      rt
        ? fT(at) +
          " (" +
          new Date(rt.d.getTime() + at * 1000).toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
          }) +
          ")"
        : fT(at),
    ]);
  const S = pathStats();
  // Apply this branch only when the analyzer state matches this case.

  if (S)
    it.push(
      ["Distance", fkm(S.d).split(" (")[0]],
      ["Farthest", fkm(S.mxd).split(" (")[0]],
    );
  const A = altSrc(),
    h = A.baro || A.gps;
  // Apply this branch only when the analyzer state matches this case.

  if (h) it.push(["Max height", arrMax(h.v).toFixed(1) + " m"]);
  const sp = pickS(SPD);
  // Apply this branch only when the analyzer state matches this case.

  if (sp)
    it.push(["Top speed", (arrMax(sp.s.v) * sp.sc * 3.6).toFixed(1) + " km/h"]);
  rb.innerHTML = it
    .map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`)
    .join("");
}

/* ---------- inputs ---------- */
// Run this demo helper and return or update the value used by the analyzer.

function demo() {
  const n = 1800,
    t = [],
    o = {};
  const k = [
    "MAG.MagX",
    "MAG.MagY",
    "MAG.MagZ",
    "BAT.Curr",
    "BAT.Volt",
    "CTUN.ThO",
    "VIBE.VibeX",
    "VIBE.VibeY",
    "VIBE.VibeZ",
    "RCOU.C1",
    "RCOU.C2",
    "RCOU.C3",
    "RCOU.C4",
    "GPS.NSats",
    "GPS.HDop",
    "MODE.Mode",
    "BARO.Alt",
    "GPS.Spd",
    "GPS.Alt",
    "GPS.Lat",
    "GPS.Lng",
    "RSSI.RXRSSI",
  ];
  // Run this callback for each matching item and update the current result or UI.
  k.forEach((x) => (o[x] = []));
  // Run this rn helper and return or update the value used by the analyzer.
  const rn = (a) => (Math.random() - 0.5) * a;

  for (let i = 0; i < n; i++) {
    const x = i * 0.05;
    t.push(x);
    // Select the matching value for this normal or fallback state.
    const th = 0.3 + 0.25 * Math.sin(x / 6) + (x > 45 ? 0.2 : 0),
      I = 4 + 55 * th,
      y = x / 20;
    o["MAG.MagX"].push(220 * Math.cos(y) + 1.6 * I + rn(5));
    o["MAG.MagY"].push(220 * Math.sin(y) - 0.8 * I + rn(5));
    o["MAG.MagZ"].push(420 + 1.1 * I + rn(5));
    o["BAT.Curr"].push(I + rn(2));
    o["BAT.Volt"].push(25.2 - 0.05 * I - x * 0.012 + rn(0.05));
    o["CTUN.ThO"].push(th);
    // Select the matching value for this normal or fallback state.
    const vb = 6 + (x > 60 ? 14 : 0) + rn(3);
    o["VIBE.VibeX"].push(vb);
    o["VIBE.VibeY"].push(vb * 0.8);
    o["VIBE.VibeZ"].push(vb * 0.6);
    o["RCOU.C1"].push(1000 + 1000 * th + rn(20));
    o["RCOU.C2"].push(1000 + 1000 * th + 90 + rn(20));
    o["RCOU.C3"].push(1000 + 1000 * th + rn(20));
    o["RCOU.C4"].push(1000 + 1000 * th + 10 + rn(20));
    // Select the matching value for this normal or fallback state.
    o["GPS.NSats"].push(x > 70 && x < 75 ? 5 : 14);
    // Select the matching value for this normal or fallback state.
    o["GPS.HDop"].push(0.8 + (x > 70 && x < 75 ? 2.5 : 0));
    // Select the matching value for this normal or fallback state.
    o["MODE.Mode"].push(x < 20 ? 0 : x < 60 ? 5 : 6);
    const al =
      // Select the matching value for this normal or fallback state.
      x < 10 ? 0 : Math.min(40, (x - 10) * 2) - (x > 80 ? (x - 80) * 4 : 0);
    o["BARO.Alt"].push(al);
    // Select the matching value for this normal or fallback state.
    o["GPS.Alt"].push(900 + al + rn(2) + (x > 70 ? (x - 70) * 0.2 : 0));
    o["GPS.Lat"].push(12.74 + 0.0004 * Math.sin(x / 14));
    o["GPS.Lng"].push(77.82 + 0.0004 * (1 - Math.cos(x / 14)));
    // Select the matching value for this normal or fallback state.
    o["RSSI.RXRSSI"].push(x > 75 && x < 80 ? 0.25 : 0.9 + rn(0.05));
    // Select the matching value for this normal or fallback state.
    o["GPS.Spd"].push(x < 20 ? 1 : 4 + 3 * Math.sin(x / 5));
  }
  const S = {};
  // Run this callback for each matching item and update the current result or UI.
  k.forEach((x) => (S[x] = { t, v: o[x] }));
  return fin({ name: "Demo flight (made-up data)", fw: "ArduPilot (demo)", S });
}
const LOGS = [];
let activeLog = -1;
// Run this moveChildren helper and return or update the value used by the analyzer.

function moveChildren(from, to) {
  while (from.firstChild) to.appendChild(from.firstChild);
}
let _chDirty = false;
// Run this saveLogState helper and return or update the value used by the analyzer.

function saveLogState() {
  // Apply this branch only when the analyzer state matches this case.

  if (activeLog < 0 || !LOGS[activeLog]) return;
  const L = LOGS[activeLog];
  L.selA = new Set(selA);
  L.selB = new Set(selB);
  L.histA = [...aiHist.A];
  L.histB = [...aiHist.B];
  L.filesA = [...aiFiles.A];
  L.filesB = [...aiFiles.B];
  // Guard or update the UI only when the relevant element is ready.

  if (!L.boxA) L.boxA = document.createElement("div");
  // Guard or update the UI only when the relevant element is ready.

  if (!L.boxB) L.boxB = document.createElement("div");
  // Guard or update the UI only when the relevant element is ready.

  if (!L.ovBox) L.ovBox = document.createElement("div");
  L.boxA.innerHTML = "";
  L.boxB.innerHTML = "";
  L.ovBox.innerHTML = "";
  moveChildren(document.querySelector("#ansA"), L.boxA);
  moveChildren(document.querySelector("#ansB"), L.boxB);
  moveChildren(document.querySelector("#ov"), L.ovBox);
  L.ovDraw = ovDraw;
  // Select the matching value for this normal or fallback state.
  L.ribHTML = $("#rib") ? $("#rib").innerHTML : "";
  // Apply this branch only when the analyzer state matches this case.

  if (typeof _saveTabPos === "function") {
    _saveTabPos();
    L.tabState = {
      cur: _curTab,
      ts: { ..._tabScroll },
      is: { ..._innerScroll },
    };
  }
}
// Build and update the visible UI content for the requested state.

function renderLogTabs() {
  const bar = document.querySelector("#logbar");
  // Apply this branch only when the analyzer state matches this case.

  if (!bar) return;
  bar.innerHTML = "";
  // Stop or fall back when the required data is empty.

  if (!LOGS.length) return;
  // Run this callback for each matching item and update the current result or UI.
  LOGS.forEach((L, i) => {
    // Select the matching value for this normal or fallback state.
    const t = E("div", "logTab" + (i === activeLog ? " on" : ""));
    t.title = L.D.name + " (" + L.D.fw + ")";
    const nm = E("span", "ltName", L.D.name);
    const fw = E("span", "ltFw", (L.D.fw || "Log").split(" ")[0]);
    const x = E("button", "ltX", "×");
    x.type = "button";
    x.title = "Close this log";
    x.onclick = (e) => {
      e.stopPropagation();
      closeLog(i);
    };
    t.onclick = () => switchLog(i);
    t.append(nm, fw, x);
    bar.append(t);
  });
  const add = E("button", "logAdd", "＋ Add log");
  add.type = "button";
  add.onclick = () => $("#file").click();
  bar.append(add);
}
// Run this switchLog helper and return or update the value used by the analyzer.

function switchLog(idx, keepTab) {
  // Continue only while enough samples or items are available.

  if (idx < 0 || idx >= LOGS.length) return;
  // Apply this branch only when the analyzer state matches this case.

  if (activeLog === idx && D === LOGS[idx].D) {
    renderLogTabs();
    return;
  }
  saveLogState();
  activeLog = idx;
  const L = LOGS[idx];
  D = L.D;
  $("#fn").textContent =
    D.name +
    " (" +
    D.fw +
    ")" +
    // Choose the empty-data result or fallback for the current view.
    (LOGS.length > 1 ? " · " + LOGS.length + " logs open" : "");
  sel.clear();
  selA.clear();
  selB.clear();
  // Run this callback for each matching item and update the current result or UI.
  (L.selA || []).forEach((k) => selA.add(k));
  // Run this callback for each matching item and update the current result or UI.
  (L.selB || []).forEach((k) => selB.add(k));
  _chDirty = true;
  const hasSavedChat = !!(
    (L.boxA && L.boxA.childNodes.length) ||
    (L.boxB && L.boxB.childNodes.length)
  );
  const hasSavedOv = !!(L.ovBox && L.ovBox.childNodes.length);
  // Apply this branch only when the analyzer state matches this case.

  if (hasSavedOv) {
    const ovEl = document.querySelector("#ov");
    ovEl.innerHTML = "";
    moveChildren(L.ovBox, ovEl);
    ovDraw = L.ovDraw || null;
    // Apply this branch only when the analyzer state matches this case.

    if ($("#rib") && L.ribHTML) $("#rib").innerHTML = L.ribHTML;
    // Use the fallback behavior when none of the earlier cases match.
  } else {
    overview(hasSavedChat);
  }
  aiHist.A.length = 0;
  aiHist.B.length = 0;
  // Run this callback for each matching item and update the current result or UI.
  (L.histA || []).forEach((m) => aiHist.A.push(m));
  // Run this callback for each matching item and update the current result or UI.
  (L.histB || []).forEach((m) => aiHist.B.push(m));
  aiFiles.A.length = 0;
  aiFiles.B.length = 0;
  // Run this callback for each matching item and update the current result or UI.
  (L.filesA || []).forEach((f) => aiFiles.A.push(f));
  // Run this callback for each matching item and update the current result or UI.
  (L.filesB || []).forEach((f) => aiFiles.B.push(f));
  renderAtt("A");
  renderAtt("B");
  // Apply this branch only when the analyzer state matches this case.

  if (hasSavedChat) {
    const aA = document.querySelector("#ansA"),
      aB = document.querySelector("#ansB");
    aA.innerHTML = "";
    aB.innerHTML = "";
    moveChildren(L.boxA, aA);
    moveChildren(L.boxB, aB);
  }
  renderLogTabs();
  // Apply this branch only when the analyzer state matches this case.

  if (L.tabState && typeof _restoreTabState === "function") {
    _restoreTabState(L.tabState);
    // Try this next state after the earlier condition does not match.
  } else if (!keepTab && window.onTab) {
    onTab("ov", true);
    // Try this next state after the earlier condition does not match.
  } else if (_curTab === "ch") {
    _chDirty = false;
    chanList();
    plotAB();
  }
}
// Run this closeLog helper and return or update the value used by the analyzer.

function closeLog(idx) {
  // Continue only while enough samples or items are available.

  if (idx < 0 || idx >= LOGS.length) return;
  // Apply this branch only when the analyzer state matches this case.

  if (idx === activeLog) saveLogState();
  LOGS.splice(idx, 1);
  // Stop or fall back when the required data is empty.

  if (!LOGS.length) {
    activeLog = -1;
    D = null;
    $("#ov").innerHTML = "";
    $("#rib").innerHTML = "";
    $("#fn").textContent = "Drop a log here or tap to choose ";
    sel.clear();
    selA.clear();
    selB.clear();
    chanList();
    plotAB();
    aiHist.A.length = 0;
    aiHist.B.length = 0;
    aiFiles.A.length = 0;
    aiFiles.B.length = 0;
    renderAtt("A");
    renderAtt("B");
    // Run this callback for each matching item and update the current result or UI.
    ["A", "B"].forEach(
      (s) =>
        (document.querySelector("#ans" + s).innerHTML =
          '<div class="chatWelcome"></div>'),
    );
    renderLogTabs();
    return;
  }
  const next =
    idx === activeLog
      ? Math.min(idx, LOGS.length - 1)
      : idx < activeLog
        ? activeLog - 1
        : activeLog;
  activeLog = -1;
  switchLog(next, true);
}
// Run this addLoadedLog helper and return or update the value used by the analyzer.

function addLoadedLog(parsed, keepTab) {
  addLoadedLogs([parsed], keepTab);
}
function addLoadedLogs(parsedLogs, keepTab) {
  if (!parsedLogs.length) return;
  saveLogState();
  parsedLogs.forEach((parsed) => {
    LOGS.push({
      D: parsed,
      selA: new Set(),
      selB: new Set(),
      histA: [],
      histB: [],
      filesA: [],
      filesB: [],
      htmlA: "",
      htmlB: "",
    });
  });
  activeLog = -1;
  switchLog(LOGS.length - 1, keepTab);
}
let parserWorker = null,
  parserJobId = 0;
const parserJobs = new Map(),
  PARSER_JOB_TIMEOUT_MS = 180000;

function parseInBackground(file) {
  if (typeof Worker === "undefined" || location.protocol === "file:")
    return parseAny(file);
  if (!parserWorker) {
    try {
      parserWorker = new Worker("js/parser-worker.js");
    } catch (error) {
      console.error("Could not start background log review", error);
      return parseAny(file);
    }
    parserWorker.onmessage = ({ data }) => {
      const job = parserJobs.get(data.id);
      if (!job) return;
      clearTimeout(job.timeout);
      parserJobs.delete(data.id);
      if (data.error) job.reject(new Error(data.error));
      else {
        try {
          if (/PX4/i.test(data.parsed.fw)) pxAlias(data.parsed.S);
          job.resolve(fin(data.parsed));
        } catch (error) {
          job.reject(error);
        }
      }
    };
    parserWorker.onerror = (event) => {
      const error = new Error(event.message || "Background log review failed.");
      console.error("Background log review failed", error);
      parserJobs.forEach((job) => {
        clearTimeout(job.timeout);
        job.reject(error);
      });
      parserJobs.clear();
      parserWorker.terminate();
      parserWorker = null;
    };
  }
  const id = ++parserJobId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      const error = new Error(
        "Log review timed out. Try attaching the file again or use a smaller log.",
      );
      if (parserWorker) {
        parserWorker.terminate();
        parserWorker = null;
      }
      parserJobs.forEach((job) => {
        clearTimeout(job.timeout);
        job.reject(error);
      });
      parserJobs.clear();
    }, PARSER_JOB_TIMEOUT_MS);
    parserJobs.set(id, { resolve, reject, timeout });
    try {
      parserWorker.postMessage({ id, file });
    } catch (error) {
      parserJobs.delete(id);
      clearTimeout(timeout);
      reject(error);
    }
  });
}

// Run this load helper and return or update the value used by the analyzer.

async function load(f) {
  try {
    return { file: f, parsed: await parseInBackground(f) };
  } catch (error) {
    return { file: f, error };
  }
}
// Run this loadMany helper and return or update the value used by the analyzer.

async function loadMany(fileList) {
  const files = Array.from(fileList);
  $("#msg").textContent =
    files.length > 1
      ? `Reviewing ${files.length} logs locally…`
      : "Reviewing " + (files[0] ? files[0].name : "log") + " locally…";
  const results = await Promise.all(files.map(load));
  const successful = results.filter((result) => result.parsed);
  const failed = results.filter((result) => result.error);
  addLoadedLogs(
    successful.map((result) => result.parsed),
    false,
  );
  $("#msg").textContent = failed.length
    ? `${successful.length} log(s) loaded; ${failed.length} failed: ${failed
        .map((result) => `${result.file.name}: ${result.error.message || result.error}`)
        .join("; ")}`
    : "";
  $("#file").value = "";
}
$("#file").onchange = (e) => e.target.files.length && loadMany(e.target.files);
const dz = $("#dz");
dz.ondragover = (e) => {
  e.preventDefault();
  dz.classList.add("on");
};
dz.ondragleave = () => dz.classList.remove("on");
dz.ondrop = (e) => {
  e.preventDefault();
  dz.classList.remove("on");
  e.dataTransfer.files.length && loadMany(e.dataTransfer.files);
};
// Apply this branch only when the analyzer state matches this case.

if ($("#demo"))
  $("#demo").onclick = () => {
    $("#msg").textContent = "";
    addLoadedLog(demo(), false);
  };
// Handle an assistant request and update the chat response.

function runAsk(sd, bi) {
  try {
    AS_ = sd;
    const ta = document.querySelector("#q" + sd);
    // Select the matching value for this normal or fallback state.
    const q = (ta ? ta.value : "").trim();
    // Apply this branch only when the analyzer state matches this case.

    if (!q) {
      // Apply this branch only when the analyzer state matches this case.

      if (ta) ta.focus();
      return;
    }
    const hasAI = typeof aiOK === "function" && aiOK();
    // Handle this AI or Ollama state without changing the chat flow.

    if (!D && !hasAI) {
      const msg =
        "Load a flight log first, press “Try demo log”, or turn ON the AI agent above.";
      $("#msg").textContent = msg;
      const out = document.querySelector("#ans" + sd);
      // Apply this branch only when the analyzer state matches this case.

      if (out) {
        // Apply this branch only when the analyzer state matches this case.

        if (out.querySelector(".chatWelcome")) out.innerHTML = "";
        const row = E("div", "msgRow ai"),
          bub = E("div", "msgBub ai err");
        bub.textContent = msg;
        row.append(bub);
        out.append(row);
        out.scrollTop = out.scrollHeight;
      }
      return;
    }
    $("#msg").textContent = "";
    // Handle this AI or Ollama state without changing the chat flow.

    if (!bi && hasAI) {
      askAI(sd, q);
      return;
    }
    askLocal(sd, q);
  } catch (err) {
    console.error("runAsk error:", err);
    const out = document.querySelector("#ans" + sd);
    // Apply this branch only when the analyzer state matches this case.

    if (out) {
      const row = E("div", "msgRow ai"),
        bub = E("div", "msgBub ai err");
      bub.textContent = "Send error: " + err.message;
      row.append(bub);
      out.append(row);
      out.scrollTop = out.scrollHeight;
    }
  }
}
// Run this callback for each matching item and update the current result or UI.
["A", "B"].forEach((sd) => {
  const b = document.querySelector("#go" + sd);
  // Apply this branch only when the analyzer state matches this case.

  if (b)
    b.addEventListener("click", (e) => {
      e.preventDefault();
      runAsk(sd);
    });
});

/* ---------- new design: viewer, explorer, answer split ---------- */
const selA = new Set(),
  selB = new Set();
// Run this thrustSeries helper and return or update the value used by the analyzer.

function thrustSeries() {
  const th = G(/^CTUN\.ThO$/);
  // Apply this branch only when the analyzer state matches this case.

  if (th) {
    const s = ds(th, 1500),
      // Select the matching value for this normal or fallback state.
      k = arrMax(s.v) <= 1.5 ? 100 : 1;
    return { t: s.t, v: s.v.map((x) => x * k) };
  }
  const ks = [
    /^motor\[\d\]/,
    /^RCOU\.C[1-4]$/,
    /actuator_outputs.*output\[[0-3]\]/,
  ]
    .map((re) =>
      Object.keys(D.S)
        .filter((k) => re.test(k))
        .sort(),
    )
    .find((a) => a.length >= 3);
  // Skip missing or invalid values so they do not distort the analysis.

  if (!ks) return null;
  const S = ks.slice(0, 4).map((k) => ds(D.S[k], 1500)),
    n = Math.min(...S.map((s) => s.v.length)),
    av = [];

  for (let i = 0; i < n; i++) av.push(mean(S.map((s) => s.v[i])));
  const all = S.flatMap((s) => s.v),
    lo = pct(all, 0.02),
    hi = pct(all, 0.995);
  return {
    t: S[0].t.slice(0, n),
    v: av.map((x) =>
      Math.max(0, Math.min(100, ((x - lo) / (hi - lo || 1)) * 100)),
    ),
  };
}
// Run this sticksAt helper and return or update the value used by the analyzer.

function sticksAt(t) {
  // Run this at helper and return or update the value used by the analyzer.
  const at = (re) => {
      const s = G(re);
      // Choose the empty-data result or fallback for the current view.
      return s ? s.v[Math.min(s.t.length - 1, bs(s.t, t))] : null;
    },
    c = [1, 2, 3, 4].map((i) => at(new RegExp("^RCIN\\.C" + i + "$"))),
    f = fam();
  // Skip missing or invalid values so they do not distort the analysis.

  if (c.every((x) => x == null)) {
    // Run this m helper and return or update the value used by the analyzer.
    const m = (k) => at(new RegExp("manual_control_setpoint\\." + k + "$")),
      r = m("y"),
      p = m("x"),
      z = m("z"),
      y = m("r");
    // Skip missing or invalid values so they do not distort the analysis.

    if (r == null && p == null) return null;
    return {
      roll: r || 0,
      pitch: -(p || 0),
      // Select the matching value for this normal or fallback state.
      thr: z == null ? -1 : z * 2 - 1,
      yaw: y || 0,
    };
  }
  // Select the matching value for this normal or fallback state.
  const v = c.map((x) => (x == null ? 1500 : x));
  // Apply this branch only when the analyzer state matches this case.

  if (f === "bf" || f === "inav")
    return {
      roll: v[0] / 500,
      pitch: -v[1] / 500,
      yaw: v[2] / 500,
      thr: (v[3] - 1500) / 500,
    };
  // Run this n helper and return or update the value used by the analyzer.
  const n = (x) => (x - 1500) / 500;
  return { roll: n(v[0]), pitch: n(v[1]), thr: n(v[2]), yaw: n(v[3]) };
}
// Run this satMap2 helper and return or update the value used by the analyzer.

function satMap2(P) {
  // Skip missing or invalid values so they do not distort the analysis.

  if (!P.geo) return null;
  const el = E("div", "sum"),
    box = E("div"),
    im = E("div"),
    cv = E("canvas"),
    ph = E("div"),
    nt = E("p", "muted"),
    la0 = P.geo.la,
    lo0 = P.geo.lo,
    kk = 111320 * Math.cos((la0 * Math.PI) / 180),
    H = 440,
    la = P.n.map((n) => la0 + n / 111320),
    lo = P.e.map((e) => lo0 + e / kk),
    M = D.modeSegs || [],
    nm = [...new Set(M.map((m) => m.n))],
    cache = new Map();
  let W = 0,
    z = 18,
    cx = 0,
    cy = 0,
    cur = 0,
    follow = false,
    dg = null;
  el.innerHTML =
    '<b>Satellite map</b> <span class="muted">Drag to move the map, scroll or use + and − to zoom. The orange dot is the drone at the replay time.</span>';
  box.style.cssText = `position:relative;height:${H}px;overflow:hidden;border-radius:8px;background:#26322e;margin:8px 0;touch-action:none;cursor:grab`;
  im.style.cssText = "position:absolute;inset:0";
  cv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
  ph.style.cssText =
    "position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;color:#fff;padding:20px";
  ph.textContent =
    "Satellite pictures can’t load in this web version because the host blocks outside images. The path is still drawn. Use the desktop app, or the link below.";
  box.append(im, ph, cv);
  const bar = E("div", "row"),
    zi = E("button", null, "+"),
    zo = E("button", null, "−"),
    ft = E("button", null, "Fit path"),
    fl = E("label", "ck"),
    fc = E("input");
  fc.type = "checkbox";
  fl.append(fc, E("span", null, "Follow drone"));
  bar.append(zi, zo, ft, fl);
  const lk = document.createElement("a");
  lk.href = `https://www.google.com/maps/@${la0},${lo0},18z/data=!3m1!1e3`;
  lk.target = "_blank";
  lk.rel = "noopener";
  lk.textContent = "Open this spot in Google Maps satellite view";
  nt.append("Imagery © Esri, Maxar, Earthstar Geographics. ", lk);
  el.append(bar, box, nt);
  // Run this fitV helper and return or update the value used by the analyzer.

  function fitV() {
    const a = arrMin(la),
      b = arrMax(la),
      c = arrMin(lo),
      d = arrMax(lo);
    z = 18;

    while (
      z > 3 &&
      (mxp(d, z) - mxp(c, z) > W * 0.8 || myp(a, z) - myp(b, z) > H * 0.8)
    )
      z--;
    cx = (mxp(c, z) + mxp(d, z)) / 2;
    cy = (myp(a, z) + myp(b, z)) / 2;
  }
  // Run this tiles helper and return or update the value used by the analyzer.

  function tiles() {
    const x0 = Math.floor((cx - W / 2) / 256),
      x1 = Math.floor((cx + W / 2) / 256),
      y0 = Math.floor((cy - H / 2) / 256),
      y1 = Math.floor((cy + H / 2) / 256),
      n = 2 ** z,
      keep = new Set();

    for (let tx = x0; tx <= x1; tx++)
      for (let ty = y0; ty <= y1; ty++) {
        // Apply this branch only when the analyzer state matches this case.

        if (ty < 0 || ty >= n) continue;
        const t2 = ((tx % n) + n) % n,
          key = `${z}/${tx}/${ty}`;
        keep.add(key);
        let i = cache.get(key);
        // Apply this branch only when the analyzer state matches this case.

        if (!i) {
          i = new Image();
          i.alt = "";
          i.style.cssText =
            "position:absolute;width:256px;height:256px;max-width:none";
          i.onerror = () => {
            ph.style.display = "flex";
          };
          i.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${t2}`;
          cache.set(key, i);
          im.append(i);
        }
        i.style.display = "block";
        i.style.left = tx * 256 - (cx - W / 2) + "px";
        i.style.top = ty * 256 - (cy - H / 2) + "px";
      }
    // Apply this map or chart optimization only for the matching view state.

    if (cache.size > 150)
      // Run this callback for each matching item and update the current result or UI.
      cache.forEach((i, k) => {
        // Apply this branch only when the analyzer state matches this case.

        if (!keep.has(k)) {
          i.remove();
          cache.delete(k);
        }
      });
    // Use the fallback behavior when none of the earlier cases match.
    else
      // Run this callback for each matching item and update the current result or UI.
      cache.forEach((i, k) => {
        // Apply this branch only when the analyzer state matches this case.

        if (!keep.has(k)) i.style.display = "none";
      });
  }
  // Render the requested visual and update the current canvas display.

  function paintM() {
    const dp = devicePixelRatio || 1;
    cv.width = W * dp;
    cv.height = H * dp;
    cv.style.width = W + "px";
    cv.style.height = H + "px";
    const g = cv.getContext("2d");
    g.scale(dp, dp);
    // Run this X helper and return or update the value used by the analyzer.
    const X = (j) => mxp(lo[j], z) - (cx - W / 2),
      // Run this Y helper and return or update the value used by the analyzer.
      Y = (j) => myp(la[j], z) - (cy - H / 2);
    g.lineWidth = 3.5;
    g.lineJoin = "round";

    for (let j = 1; j < la.length; j++) {
      const m = M.find((m) => P.t[j] >= m.t0 && P.t[j] <= m.t1);
      // Select the matching value for this normal or fallback state.
      g.globalAlpha = j <= cur ? 1 : 0.45;
      g.strokeStyle = m
        ? `hsl(${(nm.indexOf(m.n) * 67) % 360} 85% 55%)`
        : "#ffd54f";
      g.beginPath();
      g.moveTo(X(j - 1), Y(j - 1));
      g.lineTo(X(j), Y(j));
      g.stroke();
    }
    g.globalAlpha = 1;
    // Run this dot helper and return or update the value used by the analyzer.
    const dot = (j, f, l) => {
      g.fillStyle = f;
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(X(j), Y(j), 7, 0, 7);
      g.fill();
      g.stroke();
      g.fillStyle = "#fff";
      g.font = "bold 12px system-ui";
      g.fillText(l, X(j) + 10, Y(j) - 8);
    };
    dot(0, "#2e7d32", "Start");
    dot(la.length - 1, "#c62828", "End");
    dot(cur, "#ff9800", "Drone");
  }
  // Draw or repaint the requested chart, map, or UI view.

  function redrawM() {
    const w = Math.max(300, el.clientWidth - 32);
    // Apply this branch only when the analyzer state matches this case.

    if (w !== W || !cx) {
      W = w;
      box.style.width = W + "px";
      // Apply this branch only when the analyzer state matches this case.

      if (!cx) fitV();
    }
    tiles();
    paintM();
  }
  // Run this zm helper and return or update the value used by the analyzer.
  const zm = (d, x = W / 2, y = H / 2) => {
    const nz = Math.max(3, Math.min(19, z + d));
    // Apply this branch only when the analyzer state matches this case.

    if (nz === z) return;
    const f = 2 ** (nz - z);
    cx = (cx - W / 2 + x) * f - (x - W / 2);
    cy = (cy - H / 2 + y) * f - (y - H / 2);
    z = nz;
    redrawM();
  };
  box.onpointerdown = (e) => {
    dg = [e.clientX, e.clientY];
    box.setPointerCapture(e.pointerId);
    box.style.cursor = "grabbing";
  };
  box.onpointermove = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (!dg) return;
    cx -= e.clientX - dg[0];
    cy -= e.clientY - dg[1];
    dg = [e.clientX, e.clientY];
    redrawM();
  };
  box.onpointerup = box.onpointercancel = () => {
    dg = null;
    box.style.cursor = "grab";
  };
  box.onwheel = (e) => {
    e.preventDefault();
    const r = box.getBoundingClientRect();
    // Select the matching value for this normal or fallback state.
    zm(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
  };
  zi.onclick = () => zm(1);
  zo.onclick = () => zm(-1);
  ft.onclick = () => {
    fitV();
    redrawM();
  };
  fc.onchange = () => {
    follow = fc.checked;
  };
  return {
    el,
    upd: (i) => {
      cur = i;
      // Apply this branch only when the analyzer state matches this case.

      if (follow && W) {
        cx = mxp(lo[i], z);
        cy = myp(la[i], z);
      }
      redrawM();
    },
  };
}
// Run this viewer helper and return or update the value used by the analyzer.

function viewer(TR) {
  const t0 = TR.t,
    flightStart = TR.startTime ?? t0[0],
    flightDuration = Math.max(0, D.dur - flightStart),
    // Run this idx helper and return or update the value used by the analyzer.
    idx = (t) => Math.min(t0.length - 1, Math.max(0, bs(t0, t))),
    v3 = view3d(TR);
  const sl = v3.el.querySelector("input[type=range]");
  const split = E("div");
  split.append(v3.el);
  const A = altSrc(),
    bA = A.baro && ds(A.baro, 3000),
    gA = A.gps && ds(A.gps, 3000),
    rawGpsAlt = G(/^GPS\.Alt$|altitude_msl|GPS_altitude/i),
    sp0 = spdSeries(),
    spA = sp0 && ds(sp0, 3000);
  // Select the matching value for this normal or fallback state.
  const la0 = TR.geo ? TR.geo.la : null,
    // Select the matching value for this normal or fallback state.
    lo0 = TR.geo ? TR.geo.lo : null,
    // Select the matching value for this normal or fallback state.
    kk = la0 != null ? 111320 * Math.cos((la0 * Math.PI) / 180) : 111320;
  const hud = E("div", "mapHud");
  v3.scene.append(hud);
  const tl = E("div", "mapTl"),
    pb = E("button", null, "▶ Play"),
    rs = E("select"),
    scrubber = E("input"),
    tlTime = E("span", "tlTime", "0:00 / " + fT(flightDuration));
  // Run this callback for each matching item and update the current result or UI.
  [1, 2, 5, 10, 20].forEach((k) => {
    const o = E("option", null, k + "×");
    o.value = k;
    rs.append(o);
  });
  scrubber.type = "range";
  scrubber.min = flightStart;
  scrubber.max = Math.max(0.1, D.dur);
  scrubber.step = Math.max(0.05, D.dur / 1000);
  scrubber.value = flightStart;
  tl.append(pb, rs, scrubber, tlTime);
  v3.scene.append(tl);
  const stk = E("canvas"),
    sw = E("div", "stkO");
  sw.append(stk);
  v3.scene.append(sw);
  let off = null;
  sw.onpointerdown = (e) => {
    const r = sw.getBoundingClientRect();
    off = [e.clientX - r.left, e.clientY - r.top];
    sw.setPointerCapture(e.pointerId);
    sw.style.cursor = "grabbing";
  };
  sw.onpointermove = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (!off) return;
    const m = v3.mw.getBoundingClientRect();
    let x = e.clientX - m.left - off[0],
      y = e.clientY - m.top - off[1];
    x = Math.max(0, Math.min(m.width - sw.offsetWidth, x));
    y = Math.max(0, Math.min(m.height - sw.offsetHeight, y));
    sw.style.left = x + "px";
    sw.style.top = y + "px";
    sw.style.right = "auto";
    sw.style.bottom = "auto";
  };
  sw.onpointerup = sw.onpointercancel = () => {
    off = null;
    sw.style.cursor = "grab";
  };
  let T = flightStart,
    tm = null,
    rate = 1;
  // Run this val helper and return or update the value used by the analyzer.
  // Choose the empty-data result or fallback for the current view.
  const val = (s, t) => (s ? s.v[Math.min(s.t.length - 1, bs(s.t, t))] : null);
  // Run this pf helper and return or update the value used by the analyzer.
  const pf = (a, t) => {
    const k = bs(t0, t);
    // Apply this branch only when the analyzer state matches this case.

    if (k <= 0) return a[0];
    // Continue only while enough samples or items are available.

    if (k >= a.length) return a[a.length - 1];
    const a0 = t0[k - 1],
      a1 = t0[k],
      // Select the matching value for this normal or fallback state.
      u = a1 > a0 ? (t - a0) / (a1 - a0) : 0;
    return a[k - 1] + (a[k] - a[k - 1]) * u;
  };
  // Run this updateHud helper and return or update the value used by the analyzer.

  function updateHud() {
    const pe = pf(TR.e, T),
      pn = pf(TR.n, T);
    // Select the matching value for this normal or fallback state.
    const bVal = bA ? val(bA, T).toFixed(1) + " m" : "N/A";
    const gVal = gA
      ? val(gA, T).toFixed(1) + " m"
      : rawGpsAlt
        ? val(rawGpsAlt, T).toFixed(1) + " m"
        : "N/A";
    // Select the matching value for this normal or fallback state.
    const sV = spA ? val(spA, T) : null;
    const spdVal =
      sV != null
        ? `${sV.toFixed(1)} m/s (${(sV * 3.6).toFixed(0)} km/h)`
        : "N/A";
    // Select the matching value for this normal or fallback state.
    const latVal = la0 != null ? (la0 + pn / 111320).toFixed(7) : "N/A";
    // Select the matching value for this normal or fallback state.
    const lngVal = lo0 != null ? (lo0 + pe / kk).toFixed(7) : "N/A";
    hud.innerHTML = `<div><span>Baro Alt</span><b>${bVal}</b></div><div><span>GPS Alt</span><b>${gVal}</b></div><div class="full"><span>Flight Speed</span><b>${spdVal}</b></div><div><span>GPS Lat</span><b>${latVal}</b></div><div><span>GPS Lng</span><b>${lngVal}</b></div>`;
    tlTime.textContent =
      fT(Math.max(0, T - flightStart)) + " / " + fT(flightDuration);
  }
  // Run this sticks helper and return or update the value used by the analyzer.

  function sticks() {
    const dp = devicePixelRatio || 1,
      S = sticksAt(T),
      sz = 84,
      gap = 10;
    stk.width = (sz * 2 + gap) * dp;
    stk.height = (sz + 18) * dp;
    stk.style.width = sz * 2 + gap + "px";
    stk.style.height = sz + 18 + "px";
    const g = stk.getContext("2d");
    g.scale(dp, dp);
    const st = getComputedStyle(document.documentElement),
      // Run this c helper and return or update the value used by the analyzer.
      c = (n) => st.getPropertyValue(n).trim();
    g.font = "11px system-ui,sans-serif";
    [
      ["Throttle / Yaw", 0, S && S.yaw, S && S.thr],
      ["Pitch / Roll", sz + gap, S && S.roll, S && S.pitch],
      // Run this callback for each matching item and update the current result or UI.
    ].forEach(([l, x0, a, b]) => {
      g.strokeStyle = "rgba(255,255,255,.6)";
      g.lineWidth = 1;
      g.strokeRect(x0 + 0.5, 0.5, sz, sz);
      g.beginPath();
      g.moveTo(x0 + sz / 2, 0);
      g.lineTo(x0 + sz / 2, sz);
      g.moveTo(x0, sz / 2);
      g.lineTo(x0 + sz, sz / 2);
      g.stroke();
      g.fillStyle = "#e6eefc";
      g.textAlign = "center";
      // Select the matching value for this normal or fallback state.
      g.fillText(S ? l : "RC not logged", x0 + sz / 2, sz + 13);
      // Skip missing or invalid values so they do not distort the analysis.

      if (S && a != null && b != null) {
        const px = x0 + sz / 2 + Math.max(-1, Math.min(1, a)) * (sz / 2 - 8),
          py = sz / 2 - Math.max(-1, Math.min(1, b)) * (sz / 2 - 8);
        g.fillStyle = c("--accent");
        g.beginPath();
        g.arc(px, py, 7, 0, 7);
        g.fill();
      }
    });
  }
  let lu = 0;
  // Run this setT helper and return or update the value used by the analyzer.

  function setT(t, fast) {
    T = Math.max(flightStart, Math.min(D.dur, t));
    sl.value = idx(T);
    scrubber.value = T;
    v3.setT(T);
    v3.paint();
    const n = performance.now();
    // Apply this branch only when the analyzer state matches this case.

    if (!fast || n - lu > 60) {
      lu = n;
      updateHud();
      sticks();
    }
  }
  scrubber.oninput = () => setT(+scrubber.value);
  rs.onchange = () => {
    rate = +rs.value;
  };
  pb.onclick = () => {
    // Apply this branch only when the analyzer state matches this case.

    if (tm) {
      cancelAnimationFrame(tm);
      tm = null;
      pb.textContent = "▶ Play";
      setT(T);
      // Use the fallback behavior when none of the earlier cases match.
    } else {
      pb.textContent = "❚❚ Pause";
      let l = performance.now();
      // Run this stp helper and return or update the value used by the analyzer.
      const stp = (n) => {
        const dt = Math.min(0.08, (n - l) / 1000);
        l = n;
        // Select the matching enabled or disabled UI value.
        setT(T >= D.dur ? flightStart : T + dt * rate, true);
        tm = requestAnimationFrame(stp);
      };
      tm = requestAnimationFrame(stp);
    }
  };
  return { split, paint: () => setT(T) };
}
// Run this customOf helper and return or update the value used by the analyzer.

function customOf(ks) {
  const keep = [...sel],
    q0 = qs;
  sel.clear();
  // Run this callback for each matching item and update the current result or UI.
  ks.forEach((k) => sel.add(k));
  qs = [];
  let r;
  try {
    r = checks.custom();
  } finally {
    sel.clear();
    // Run this callback for each matching item and update the current result or UI.
    keep.forEach((k) => sel.add(k));
    qs = q0;
  }
  return r;
}
// Run this plotAB helper and return or update the value used by the analyzer.

function plotAB() {
  [
    [selA, "#chpA", "A"],
    [selB, "#chpB", "B"],
    // Run this callback for each matching item and update the current result or UI.
  ].forEach(([st, id, n]) => {
    const c = $(id);
    // Stop this branch when the required data or view is unavailable.

    if (!c) return;
    // Apply this branch only when the analyzer state matches this case.

    if (!st.size) {
      c.innerHTML = `<div class="sum"></div>`;
      return;
    }
    const r = customOf([...st]);
    r.title = "Graph " + n;
    render({ custom: r }, ["custom"], c);
    // Run this callback for each matching item and update the current result or UI.
    c.querySelectorAll(".card").forEach((b) => boxRO.observe(b));
  });
  linkAB();
}
// Run this linkAB helper and return or update the value used by the analyzer.

function linkAB() {}
// Run this splitAns helper and return or update the value used by the analyzer.

function splitAns() {
  const a = $("#ans"),
    g = document.createElement("div"),
    L = document.createElement("div");
  g.className = "ansG";
  L.className = "ansL";
  let any = false;
  // Run this callback for each matching item and update the current result or UI.
  a.querySelectorAll(".card").forEach((c) => {
    const ch = c.querySelector(".chart");
    // Apply this branch only when the analyzer state matches this case.

    if (!ch) return;
    const h = c.querySelector("h3"),
      box = document.createElement("div"),
      t = document.createElement("h4");
    box.className = "gbox";
    // Select the matching value for this normal or fallback state.
    t.textContent = h ? h.textContent : "";
    const hint = ch.nextElementSibling;
    box.append(t, ch);
    // Apply this branch only when the analyzer state matches this case.

    if (hint && hint.tagName === "P") box.append(hint);
    g.append(box);
    any = true;
  });

  while (a.firstChild) L.append(a.firstChild);
  a.append(L);
  // Apply this branch only when the analyzer state matches this case.

  if (any) a.append(g);
  a.classList.toggle("askgrid", any);
  // Run this callback for each matching item and update the current result or UI.
  a.querySelectorAll(".card,.gbox").forEach((b) => boxRO.observe(b));
}
let _curTab = "ov";
const _tabScroll = { ov: 0, ask: 0, ch: 0 },
  _innerScroll = { ansA: 0, ansB: 0, clA: 0, clB: 0 };
// Run this _saveTabPos helper and return or update the value used by the analyzer.

function _saveTabPos() {
  _tabScroll[_curTab] =
    window.scrollY || document.documentElement.scrollTop || 0;
  // Run this callback for each matching item and update the current result or UI.
  ["ansA", "ansB", "clA", "clB"].forEach((id) => {
    const el = document.getElementById(id);
    // Guard or update the UI only when the relevant element is ready.

    if (el && el.offsetParent) _innerScroll[id] = el.scrollTop;
  });
}
// Run this _restoreTabPos helper and return or update the value used by the analyzer.

function _restoreTabPos(n) {
  const y = _tabScroll[n] || 0;
  window.scrollTo(0, y);
  requestAnimationFrame(() => {
    window.scrollTo(0, y);
    // Run this callback for each matching item and update the current result or UI.
    ["ansA", "ansB", "clA", "clB"].forEach((id) => {
      const el = document.getElementById(id);
      // Skip missing or invalid values so they do not distort the analysis.

      if (el && el.offsetParent && _innerScroll[id] != null)
        el.scrollTop = _innerScroll[id];
    });
  });
}
// Run this _restoreTabState helper and return or update the value used by the analyzer.

function _restoreTabState(st) {
  // Apply this branch only when the analyzer state matches this case.

  if (!st) return;
  Object.assign(_tabScroll, st.ts || {});
  Object.assign(_innerScroll, st.is || {});
  onTab(st.cur || "ov", true);
}
let _rpRaf = 0;
// Render the requested visual and update the current canvas display.

function repaintVisibleGraphs(force) {
  // Stop this branch when the required data or view is unavailable.

  if (!D) return;
  cancelAnimationFrame(_rpRaf);
  _rpRaf = requestAnimationFrame(() => {
    _rpRaf = 0;
    // Stop this branch when the required data or view is unavailable.

    if (!D) return;
    const pane = document.getElementById("p-" + _curTab);
    // Apply this branch only when the analyzer state matches this case.

    if (!pane) return;
    redraws = redraws.filter((x) => !x.cv || x.cv.isConnected);
    redraws.forEach((entry) => {
      if (pane.contains(entry.cv) && entry.cv.offsetParent && !entry.cv._d)
        entry();
    });
    // Apply this branch only when the analyzer state matches this case.

    if (_curTab === "ask") {
      // Run this callback for each matching item and update the current result or UI.
      pane.querySelectorAll("details.dd[open]").forEach((dd) => {
        // Apply this branch only when the analyzer state matches this case.

        if (typeof dd._ensure === "function") dd._ensure();
      });
    }
    // Run this callback for each matching item and update the current result or UI.
    pane.querySelectorAll("canvas").forEach((c) => {
      // Guard or update the UI only when the relevant element is ready.

      if (!c._d || !c.offsetParent || !c.parentNode) return;
      const w = Math.max(260, Math.floor(c.parentNode.clientWidth - 2));
      // Handle this AI or Ollama state without changing the chat flow.

      if (force || !c._painted || c._lw !== w) paintC0(c);
    });
    // Apply this branch only when the analyzer state matches this case.

    if (_curTab === "ov" && force && typeof ovDraw === "function") ovDraw();
  });
}

const boxRO = new ResizeObserver((entries) => {
  // Stop this branch when the required data or view is unavailable.

  if (!D) return;
  // Apply this branch only when the analyzer state matches this case.

  if (!boxRO._q) boxRO._q = new Set();
  // Run this callback for each matching item and update the current result or UI.
  entries.forEach((en) => {
    const c = en.target.querySelector("canvas");
    // Apply this branch only when the analyzer state matches this case.

    if (c && c._d) boxRO._q.add(c);
  });
  cancelAnimationFrame(boxRO._f);
  boxRO._f = requestAnimationFrame(() => {
    const list = [...boxRO._q];
    boxRO._q.clear();
    // Run this callback for each matching item and update the current result or UI.
    list.forEach((c) => {
      // Guard or update the UI only when the relevant element is ready.

      if (!c.isConnected || !c.offsetParent || !c.parentNode) return;
      const w = Math.max(260, Math.floor(c.parentNode.clientWidth - 2));
      // Select the matching value for this normal or fallback state.
      const h = c.parentNode.style.height ? c.parentNode.clientHeight : 0;
      // Handle this AI or Ollama state without changing the chat flow.

      if (!c._painted || c._lw !== w || (h && c._ph !== h)) {
        c._ph = h;
        paintC0(c);
      }
    });
  });
});
window.onTab = (n, skipSave) => {
  const rib = $("#rib");
  if (rib) rib.classList.toggle("is-hidden", n !== "ov");
  // Apply this branch only when the analyzer state matches this case.

  if (!skipSave && _curTab === n) return;
  // Apply this branch only when the analyzer state matches this case.

  if (!skipSave) _saveTabPos();
  _curTab = n;
  document
    .querySelectorAll(".tabs button")
    // Run this callback for each matching item and update the current result or UI.
    .forEach((b) => b.classList.toggle("on", b.dataset.t === n));
  document
    .querySelectorAll(".pane")
    // Run this callback for each matching item and update the current result or UI.
    .forEach((p) => p.classList.toggle("on", p.id === "p-" + n));
  _restoreTabPos(n);
  // Apply this branch only when the analyzer state matches this case.

  if (n === "ch" && _chDirty && D) {
    _chDirty = false;
    requestAnimationFrame(() => {
      chanList();
      plotAB();
    });
  } else repaintVisibleGraphs(false);
};
document
  .querySelectorAll(".tabs button")
  // Run this callback for each matching item and update the current result or UI.
  .forEach((b) => (b.onclick = () => onTab(b.dataset.t)));
const graphLinkControl = $("#lnk");
if (graphLinkControl) {
  graphLinkControl.onchange = () => setGLink(graphLinkControl.checked);
}
plotAB();
addEventListener("resize", () => repaintVisibleGraphs(true));
document.addEventListener("visibilitychange", () => {
  // Guard or update the UI only when the relevant element is ready.

  if (!document.hidden) repaintVisibleGraphs(false);
});
