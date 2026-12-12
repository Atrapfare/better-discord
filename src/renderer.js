(function (root) {
    "use strict";

    const ENTITLEMENTS_MARKER = "canUseCustomStickersEverywhere:";
    // runtimeHashMessageKey("STREAM_FPS_OPTION") aus Discords discord-intl-Loader.
    const STREAM_OPTIONS_MARKER = "bW+JCW";
    const INSTALL_MARKER = "__streamQualityUnlockerInstalled__";
    const IDENTIFIER = String.raw`[A-Za-z_$][\w$]*`;
    const BOOST_REQUIREMENT = new RegExp(`guildPremiumTier:${IDENTIFIER}\\.${IDENTIFIER}\\.TIER_\\d,?`, "g");

    function replaceExactlyOnce(source, property) {
        const matches = source.match(new RegExp(property, "g")) || [];
        if (matches.length !== 1) {
            throw new Error(`${property}: ${matches.length} statt genau eines Vorkommens gefunden`);
        }

        return source.replace(property, "$&()=>true,_$&");
    }

    function transformFactorySource(source) {
        if (source.includes(ENTITLEMENTS_MARKER)) {
            let patched = replaceExactlyOnce(source, "canUseHighVideoUploadQuality:");
            patched = replaceExactlyOnce(patched, "canStreamQuality:");

            return {
                patch: "entitlements",
                source: patched
            };
        }

        if (source.includes(STREAM_OPTIONS_MARKER)) {
            const requirements = source.match(BOOST_REQUIREMENT) || [];
            // Andere Module duerfen dieselbe FPS-Beschriftung ohne Qualitaetstabelle referenzieren.
            if (requirements.length === 0) return null;

            BOOST_REQUIREMENT.lastIndex = 0;
            return {
                patch: "streamOptions",
                source: source.replace(BOOST_REQUIREMENT, "")
            };
        }

        return null;
    }

    // Webpack-Fabriken koennen Funktionen, Objektmethoden oder Pfeilfunktionen sein.
    function compileFactory(source) {
        const isArrowFunction = source.startsWith("(");
        const expression = `0,${isArrowFunction ? "" : "function"}${source.slice(source.indexOf("("))}`;
        return (0, eval)(expression);
    }

    function createWebpackPatcher(logger) {
        const applied = {
            entitlements: false,
            streamOptions: false
        };
        const factoryStates = new WeakMap();
        const factoryProxies = new WeakMap();

        function getFactoryState(factory) {
            let state = factoryStates.get(factory);
            if (state) return state;

            state = {
                attempted: false,
                factory
            };
            factoryStates.set(factory, state);
            return state;
        }

        function prepareFactory(factory) {
            const state = getFactoryState(factory);
            if (state.attempted) return state;
            state.attempted = true;

            try {
                const result = transformFactorySource(String(factory));
                if (!result) return state;

                const patchedFactory = compileFactory(result.source);
                state.factory = patchedFactory;
                applied[result.patch] = true;
                logger.info(`[StreamQuality] Patch angewendet: ${result.patch}`);
            } catch (error) {
                logger.error("[StreamQuality] Modul wird unveraendert geladen; Patch fehlgeschlagen:", error);
            }

            return state;
        }

        function wrapFactory(factory) {
            if (typeof factory !== "function") return factory;
            if (factoryProxies.has(factory)) return factoryProxies.get(factory);

            const proxy = new Proxy(factory, {
                apply(target, thisArg, args) {
                    const state = prepareFactory(target);
                    try {
                        return Reflect.apply(state.factory, thisArg, args);
                    } catch (error) {
                        if (state.factory === target) throw error;

                        logger.error("[StreamQuality] Gepatchtes Modul fehlgeschlagen; Original wird geladen:", error);
                        return Reflect.apply(target, thisArg, args);
                    }
                }
            });
            factoryProxies.set(factory, proxy);
            factoryProxies.set(proxy, proxy);
            return proxy;
        }

        function patchModules(modules) {
            for (const key of Reflect.ownKeys(modules)) {
                const descriptor = Object.getOwnPropertyDescriptor(modules, key);
                if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "function") continue;

                const wrapped = wrapFactory(descriptor.value);
                if (wrapped === descriptor.value) continue;

                try {
                    Object.defineProperty(modules, key, { ...descriptor, value: wrapped });
                } catch (error) {
                    logger.error(`[StreamQuality] Modul ${String(key)} konnte nicht vorbereitet werden:`, error);
                }
            }

            return new Proxy(modules, {
                set(target, key, value, receiver) {
                    return Reflect.set(target, key, wrapFactory(value), receiver);
                }
            });
        }

        function report() {
            const missing = Object.entries(applied)
                .filter(([, isApplied]) => !isApplied)
                .map(([name]) => name);

            if (missing.length === 0) {
                logger.info("[StreamQuality] Beide Stream-Patches sind aktiv.");
                return;
            }

            logger.warn(`[StreamQuality] Noch nicht angewendet: ${missing.join(", ")}. Nachgeladene Module werden weiterhin ueberwacht.`);
        }

        return {
            patchModules,
            report,
            getStatus: () => ({ ...applied })
        };
    }

    function install(rootObject) {
        if (rootObject[INSTALL_MARKER]) return;
        Object.defineProperty(rootObject, INSTALL_MARKER, { value: true });

        const patcher = createWebpackPatcher(console);
        Object.defineProperty(rootObject.Function.prototype, "m", {
            configurable: true,
            enumerable: false,
            set(originalModules) {
                Object.defineProperty(this, "m", {
                    configurable: true,
                    enumerable: true,
                    writable: true,
                    value: originalModules
                });

                if (!originalModules || typeof originalModules !== "object") return;
                if (!String(this).includes("exports:{}")) return;

                try {
                    const proxiedModules = patcher.patchModules(originalModules);
                    Object.defineProperty(this, "m", {
                        configurable: true,
                        enumerable: true,
                        writable: true,
                        value: proxiedModules
                    });
                } catch (error) {
                    console.error("[StreamQuality] Webpack konnte nicht vorbereitet werden:", error);
                }
            }
        });

        rootObject.setTimeout(patcher.report, 30000);
        console.info("[StreamQuality] Webpack-Hook aktiv; Discord wird ansonsten unveraendert geladen.");
    }

    const api = {
        transformFactorySource,
        compileFactory,
        createWebpackPatcher,
        install
    };

    if (typeof module === "object" && module.exports && typeof process === "object" && process.versions?.node) {
        module.exports = api;
    } else {
        install(root);
    }
})(globalThis);
