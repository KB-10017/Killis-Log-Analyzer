const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

test("parser worker normalizes channel timestamps off the UI thread", async () => {
  const context = {
    DataView,
    TextDecoder,
    Uint8Array,
    console,
    setTimeout,
    clearTimeout,
  };
  context.self = context;
  context.postMessage = (message) => {
    context.result = message;
  };
  context.importScripts = () => {
    const parser = fs.readFileSync(path.join(__dirname, "../js/parser.js"), "utf8");
    vm.runInContext(parser, vm.createContext(context));
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../js/parser-worker.js"), "utf8"),
    context,
  );

  const source =
    "loopIteration,time (us),gyroADC[0],gyroADC[1],gyroADC[2],foo\n" +
    "0,2000000,1,1,1,1\n1,3000000,2,2,2,2";
  await context.onmessage({
    data: {
      id: 1,
      file: {
        name: "test.csv",
        arrayBuffer: async () => new TextEncoder().encode(source).buffer,
      },
    },
  });

  assert.equal(context.result.id, 1);
  assert.equal(context.result.parsed.S["gyroADC[0]"].t[0], 0);
  assert.equal(context.result.parsed.dur, 1);
  assert.equal(context.result.parsed.modeSegs, undefined);
  assert.equal(context.result.parsed.workerNormalized, true);

  const mainContext = {
    bfAlias: () => {},
    modesOf: () => [{ n: "Auto", t0: 0, t1: 1 }],
    pxAlias: () => {},
  };
  vm.createContext(mainContext);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../js/parser.js"), "utf8"),
    mainContext,
  );
  mainContext.flight = context.result.parsed;
  const finalized = vm.runInContext("fin(flight)", mainContext);

  assert.equal(finalized.S["gyroADC[0]"].t[0], 0);
  assert.equal(finalized.dur, 1);
  assert.equal(finalized.modeSegs[0].n, "Auto");
  assert.equal(finalized.workerNormalized, undefined);
});
