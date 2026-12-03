const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const engine = fs.readFileSync(path.join(__dirname, "../js/engine.js"), "utf8");
const start = engine.indexOf("const armingTimes = new WeakMap();");
const end = engine.indexOf("// Run this disarmingTime helper", start);
const armingSource = engine.slice(start, end);

function findArmingTime(fw, channels) {
  const context = {
    D: { fw, S: channels, msgs: [] },
    G: (pattern) => {
      const key = Object.keys(channels).find((name) => {
        pattern.lastIndex = 0;
        return pattern.test(name);
      });
      return key ? channels[key] : null;
    },
    arrMin: (values) => Math.min(...values),
  };
  vm.createContext(context);
  vm.runInContext(armingSource, context);
  return vm.runInContext("armingTime()", context);
}

test("Betaflight and INAV graph/replay start at the ARM mode bit", () => {
  const channels = {
    flightModeFlags: { t: [0, 1, 2, 3], v: [0, 0, 1, 1] },
    "rcCommand[3]": { t: [0, 1, 2, 3], v: [1500, 1500, 1500, 1500] },
  };

  assert.equal(findArmingTime("Betaflight", channels), 2);
  assert.equal(findArmingTime("INAV", channels), 2);
});
