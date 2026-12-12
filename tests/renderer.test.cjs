"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const {
    transformFactorySource,
    compileFactory,
    createWebpackPatcher
} = require("../src/renderer.js");

const entitlementSource = `function(module,exports,require){
    const features={
        canUseCustomStickersEverywhere:function(){return false},
        canUseHighVideoUploadQuality:function(user){return false},
        canStreamQuality:function(user,guild){return false},
        canUseClientThemes:function(){return false},
        isPremium:function(){return false}
    };
    module.exports=features;
}`;

const streamOptionsSource = `function(module,exports,require){
    const enumModule={T:{TIER_1:1,TIER_2:2,TIER_3:3}};
    const labels={"bW+JCW":"FPS"};
    module.exports=[
        {name:"720p30",fps:30,resolution:720,premiumType:2,guildPremiumTier:enumModule.T.TIER_1},
        {name:"1440p60",fps:60,resolution:1440,guildPremiumTier:enumModule.T.TIER_3,premiumType:2},
        {name:"4k60",guildPremiumTier:enumModule.T.TIER_3,fps:60,resolution:2160}
    ];
}`;

function quietLogger() {
    return {
        infos: [],
        warnings: [],
        errors: [],
        info(...args) { this.infos.push(args); },
        warn(...args) { this.warnings.push(args); },
        error(...args) { this.errors.push(args); }
    };
}

function execute(factory) {
    const module = { exports: {} };
    factory(module, module.exports, function () {});
    return module.exports;
}

test("Berechtigungen: nur die zwei Stream-Pruefungen werden ersetzt", () => {
    const result = transformFactorySource(entitlementSource);
    assert.equal(result.patch, "entitlements");
    assert.match(result.source, /canStreamQuality:\(\)=>true,_canStreamQuality:/);
    assert.match(result.source, /canUseHighVideoUploadQuality:\(\)=>true,_canUseHighVideoUploadQuality:/);

    const features = execute(compileFactory(result.source));
    assert.equal(features.canStreamQuality(), true);
    assert.equal(features.canUseHighVideoUploadQuality(), true);
    assert.equal(features._canStreamQuality(), false);
    assert.equal(features._canUseHighVideoUploadQuality(), false);
    assert.equal(features.canUseCustomStickersEverywhere(), false);
    assert.equal(features.canUseClientThemes(), false);
    assert.equal(features.isPremium(), false);
});

test("Boost-Anforderungen verschwinden, Qualitaetswerte bleiben exakt erhalten", () => {
    const result = transformFactorySource(streamOptionsSource);
    assert.equal(result.patch, "streamOptions");
    assert.doesNotMatch(result.source, /guildPremiumTier:/);

    const options = execute(compileFactory(result.source));
    assert.deepEqual(options, [
        { name: "720p30", fps: 30, resolution: 720, premiumType: 2 },
        { name: "1440p60", fps: 60, resolution: 1440, premiumType: 2 },
        { name: "4k60", fps: 60, resolution: 2160 }
    ]);
});

test("Unbeteiligte Module werden nicht transformiert", () => {
    const source = "function(module){module.exports={isPremium:function(){return false}}}";
    assert.equal(transformFactorySource(source), null);
});

test("Vorbereitete und nachgeladene Module erhalten denselben Patch", () => {
    for (const lazy of [false, true]) {
        const logger = quietLogger();
        const patcher = createWebpackPatcher(logger);
        const factory = compileFactory(entitlementSource);
        const modules = lazy ? {} : { features: factory };
        const proxied = patcher.patchModules(modules);

        if (lazy) proxied.features = factory;

        const features = execute(modules.features);
        assert.equal(features.canStreamQuality(), true);
        assert.equal(features.canUseHighVideoUploadQuality(), true);
        assert.deepEqual(patcher.getStatus(), { entitlements: true, streamOptions: false });
    }
});

test("Mehrfaches Zuweisen einer Fabrik erzeugt keine Proxy-Kette", () => {
    const patcher = createWebpackPatcher(quietLogger());
    const modules = { features: compileFactory(entitlementSource) };
    const proxied = patcher.patchModules(modules);
    const wrapped = modules.features;

    proxied.features = wrapped;
    assert.equal(modules.features, wrapped);
    assert.equal(execute(wrapped).canStreamQuality(), true);
});

test("Ein unvollstaendiges Berechtigungsziel bleibt vollstaendig original", () => {
    const brokenSource = entitlementSource.replace("canStreamQuality:function(user,guild){return false},", "");
    assert.throws(() => transformFactorySource(brokenSource), /genau eines Vorkommens/);

    const logger = quietLogger();
    const patcher = createWebpackPatcher(logger);
    const modules = { features: compileFactory(brokenSource) };
    patcher.patchModules(modules);

    const features = execute(modules.features);
    assert.equal(features.canUseHighVideoUploadQuality(), false);
    assert.equal(features.canStreamQuality, undefined);
    assert.equal(patcher.getStatus().entitlements, false);
    assert.equal(logger.errors.length, 1);
});

test("FPS-Beschriftungen ohne Boost-Tabelle bleiben unveraendert", () => {
    const changedSource = streamOptionsSource.replace(/guildPremiumTier:[^,}]+/g, "boostRequirement:0");
    assert.equal(transformFactorySource(changedSource), null);
});

test("Renderer installiert den Function-prototype-Hook vor Webpack", () => {
    const rendererPath = path.join(__dirname, "..", "src", "renderer.js");
    const renderer = fs.readFileSync(rendererPath, "utf8");
    const logger = quietLogger();
    const context = vm.createContext({
        console: logger,
        setTimeout() { return 1; }
    });

    vm.runInContext(renderer, context);
    vm.runInContext(`var webpackRequire=function(){var module={exports:{}};return module;};`, context);
    context.webpackRequire.m = { features: compileFactory(entitlementSource) };

    const features = vm.runInContext(`(()=>{
        const module={exports:{}};
        webpackRequire.m.features(module,module.exports,function(){});
        return module.exports;
    })()`, context);

    assert.equal(features.canStreamQuality(), true);
    assert.equal(features.canUseHighVideoUploadQuality(), true);
    assert.equal(features._canStreamQuality(), false);
});
