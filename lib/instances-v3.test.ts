// v3 instance parsing: type + base_url replaces providers.toml.
import { expect, test } from "bun:test";
import { normalizeProviderTypes } from "./provider-types";
import { instanceToV2, normalizeV3Instances, typeToV2Provider } from "./instances-v3";

const TYPES = normalizeProviderTypes({
  version: 3,
  provider_types: {
    tm: {
      chat: "{base}/api/v3",
      responses: "{base}/api/v3",
      anthropic: "{base}/api/anthropic",
      models: "{base}/api/v3/models",
      supported_wires: ["anthropic", "chat", "responses"],
    },
    openrouter: {
      chat: "{base}/v1",
      responses: "{base}/v1",
      anthropic: "{base}{anthropic_base}",
      models: "{base}/v1/models",
      default_wires: ["anthropic", "chat"],
    },
    "anthropic-mirror": {
      anthropic: "{base}/anthropic",
      chat: "{base}/anthropic",
      auth: { anthropic: "bearer" },
    },
  },
}).types;

function parse(instances: Record<string, unknown>) {
  return normalizeV3Instances({ version: 3, instances }, TYPES).instances;
}

test("minimal instance needs only type, base_url and secret", () => {
  const instances = parse({
    globalai: { type: "openrouter", base_url: "https://globalai.vip", secret_key_name: "globalai" },
  });
  const inst = instances.globalai;
  expect(inst).toMatchObject({
    type: "openrouter",
    baseUrl: "https://globalai.vip",
    secretKeyName: "globalai",
    piProfile: ["default"],
    // default_wires from the type supplies the selection
    wires: ["anthropic", "chat"],
    primaryWire: undefined,
  });

  const provider = typeToV2Provider(inst, TYPES.openrouter);
  expect(provider.wires.chat).toEqual({ base_url: "https://globalai.vip/v1", auth: "bearer" });
  expect(provider.wires.responses?.base_url).toBe("https://globalai.vip/v1");
  expect(provider.models_url).toBe("https://globalai.vip/v1/models");
  // No declarations => no model rules, everything discovered stays visible.
  expect(provider.models).toEqual([]);
  expect(provider.model_exclude).toEqual([]);
});

test("anthropic_base is applied only to the anthropic wire", () => {
  const inst = parse({
    xmplan: {
      type: "openrouter",
      base_url: "https://token-plan-cn.xiaomimimo.com",
      anthropic_base: "/anthropic",
      secret_key_name: "xiaomiplan",
      wires: ["anthropic", "chat", "responses"],
    },
  }).xmplan;
  const provider = typeToV2Provider(inst, TYPES.openrouter);
  expect(provider.wires.anthropic?.base_url).toBe("https://token-plan-cn.xiaomimimo.com/anthropic");
  expect(provider.wires.chat?.base_url).toBe("https://token-plan-cn.xiaomimimo.com/v1");
});

test("discovery_proxy is instance-local and reaches the provider discovery request", () => {
  const inst = parse({
    google: {
      type: "tm",
      base_url: "https://google.example",
      secret_key_name: "google",
      wires: ["chat"],
      discovery_proxy: "socks5h://proxy.example:7890",
    },
  }).google;
  expect(inst.discoveryProxy).toBe("socks5h://proxy.example:7890");
  expect(instanceToV2(inst, TYPES.tm).discovery_proxy).toBe("socks5h://proxy.example:7890");
  expect(typeToV2Provider(inst, TYPES.tm).discovery_proxy).toBeUndefined();
});

test("model_catalog maps to catalog_id without renaming the wire id", () => {
  const inst = parse({
    gzlangze: {
      type: "tm",
      base_url: "https://token.gzlangze.cn",
      secret_key_name: "gzlangze",
      wires: ["anthropic", "responses"],
      models: {
        "cmcc-dsv41017-free": { model_catalog: "deepseek/deepseek-v4.1-flash" },
        "TC/glm-5.3": { model_catalog: "zhipuai/glm-5.3", image_input: false },
      },
    },
  }).gzlangze;

  const provider = typeToV2Provider(inst, TYPES.tm);
  const ids = provider.models.map((m) => m.publicId);
  expect(ids).toEqual(["cmcc-dsv41017-free", "TC/glm-5.3"]);
  // Renaming is out of scope: upstream is always the id itself.
  expect(provider.models.every((m) => m.upstream === m.publicId)).toBe(true);
  expect(provider.models[0].catalog_id).toBe("deepseek/deepseek-v4.1-flash");
  expect(provider.models[1].image_input).toBe(false);
});

test("models_exclude accepts both array and table forms", () => {
  const instances = parse({
    a: {
      type: "tm",
      base_url: "https://a.example",
      secret_key_name: "a",
      wires: ["anthropic"],
      models_exclude: ["cosyvoice-*", "omnihuman-*"],
    },
    b: {
      type: "tm",
      base_url: "https://b.example",
      secret_key_name: "b",
      wires: ["anthropic"],
      models_exclude: { patterns: ["typesafe/jev-*"] },
    },
  });
  expect(instances.a.modelsExclude).toEqual(["cosyvoice-*", "omnihuman-*"]);
  expect(instances.b.modelsExclude).toEqual(["typesafe/jev-*"]);
});

test("override can change one endpoint without restating the type", () => {
  const inst = parse({
    kimt: {
      type: "anthropic-mirror",
      base_url: "https://api.kimi.com/coding",
      secret_key_name: "kimitoken",
      wires: ["anthropic", "chat"],
      override: { chat: { base_url: "https://api.kimi.com/coding/" } },
    },
  }).kimt;
  const provider = typeToV2Provider(inst, TYPES["anthropic-mirror"]);
  // type default wins for anthropic, override applies to chat only
  expect(provider.wires.anthropic).toEqual({ base_url: "https://api.kimi.com/coding/anthropic", auth: "bearer" });
  expect(provider.wires.chat?.base_url).toBe("https://api.kimi.com/coding");
});

test("launcher-specific instance fields and defaults do not break Pi", () => {
  const instances = normalizeV3Instances({
    version: 3,
    defaults: {
      cld_skip_permissions: true,
      cdx_bypass_approvals: true,
    },
    instances: {
      work: {
        type: "tm",
        base_url: "https://x",
        secret_key_name: "x",
        wires: ["chat"],
        cld_enable: true,
        codex_enable: true,
        cdx_future_option: { enabled: true },
      },
    },
  }, TYPES).instances;
  expect(instances.work.baseUrl).toBe("https://x");
  expect((instances.work as Record<string, unknown>).codex_enable).toBeUndefined();

  expect(() => parse({
    work: {
      type: "tm",
      base_url: "https://x",
      secret_key_name: "x",
      wires: ["chat"],
      typo_field: true,
    },
  })).toThrow(/unknown key "typo_field"/);

  expect(() => normalizeV3Instances({
    version: 3,
    defaults: { wires: ["chat"] },
    instances: {},
  }, TYPES)).toThrow(/defaults.*wires/);
});

test("unknown type, unsupported wire and unknown model keys are rejected", () => {
  expect(() => parse({
    x: { type: "nope", base_url: "https://x", secret_key_name: "x" },
  })).toThrow(/unknown type "nope"/);

  expect(() => parse({
    x: { type: "anthropic-mirror", base_url: "https://x", secret_key_name: "x", wires: ["responses"] },
  })).toThrow(/responses is not supported by type anthropic-mirror/);

  expect(() => parse({
    x: {
      type: "tm",
      base_url: "https://x",
      secret_key_name: "x",
      wires: ["anthropic"],
      models: { m: { upstream: "other" } },
    },
  })).toThrow(/unknown key "upstream"/);
});

test("multi-wire types without defaults require an explicit wires list", () => {
  expect(() => parse({
    x: { type: "tm", base_url: "https://x", secret_key_name: "x" },
  })).toThrow(/required when the type has no default_wires/);
});

test("projection keeps the v2 instance contract for the provider builder", () => {
  const inst = parse({
    gzlangze: {
      type: "tm",
      base_url: "https://token.gzlangze.cn",
      secret_key_name: "gzlangze",
      pi_profile: ["default", "token"],
      wires: ["anthropic", "chat", "responses"],
      primary_wire: "anthropic",
      pi_models_exclude: ["^text-embedding-"],
    },
  }).gzlangze;
  expect(instanceToV2(inst, TYPES.tm)).toEqual({
    provider_name: "tm",
    secret_key_name: "gzlangze",
    pi_profile: ["default", "token"],
    wires: ["anthropic", "chat", "responses"],
    primary_wire: "anthropic",
    models: { include: [], exclude: [] },
    pi_models_exclude: ["^text-embedding-"],
  });
});

test("top-level auth overrides the type default for the anthropic wire", () => {
  const types = normalizeProviderTypes({
    version: 3,
    provider_types: {
      plain: { anthropic: "{base}", models: "{base}/v1/models", supported_wires: ["anthropic"] },
    },
  }).types;
  const inst = normalizeV3Instances({
    version: 3,
    instances: {
      kimt: {
        type: "plain",
        base_url: "https://api.kimi.com/coding",
        secret_key_name: "kimitoken",
        wires: ["anthropic"],
        auth: "bearer",
      },
    },
  }, types).instances.kimt;

  const provider = typeToV2Provider(inst, types.plain);
  expect(provider.wires.anthropic).toEqual({
    base_url: "https://api.kimi.com/coding",
    auth: "bearer",
  });
});

test("per-wire override still beats the instance-level auth", () => {
  const types = normalizeProviderTypes({
    version: 3,
    provider_types: {
      plain: { anthropic: "{base}", supported_wires: ["anthropic"] },
    },
  }).types;
  const inst = normalizeV3Instances({
    version: 3,
    instances: {
      x: {
        type: "plain",
        base_url: "https://a.example",
        secret_key_name: "s",
        wires: ["anthropic"],
        auth: "bearer",
        override: { anthropic: { auth: "x-api-key" } },
      },
    },
  }, types).instances.x;
  expect(typeToV2Provider(inst, types.plain).wires.anthropic?.auth).toBe("x-api-key");
});

test("an invalid top-level auth is rejected", () => {
  const types = normalizeProviderTypes({
    version: 3,
    provider_types: { plain: { anthropic: "{base}", supported_wires: ["anthropic"] } },
  }).types;
  expect(() => normalizeV3Instances({
    version: 3,
    instances: {
      x: { type: "plain", base_url: "https://a", secret_key_name: "s", wires: ["anthropic"], auth: "basic" },
    },
  }, types)).toThrow(/auth: expected x-api-key or bearer/);
});

test("pi_wires subsets instance wires for Pi without changing instance wires", () => {
  const inst = normalizeV3Instances({
    version: 3,
    instances: {
      gz: {
        type: "tm",
        base_url: "https://token.gzlangze.cn",
        secret_key_name: "gz",
        wires: ["anthropic", "chat", "responses"],
        pi_wires: ["anthropic"],
        primary_wire: "anthropic",
      },
    },
  }, TYPES).instances.gz;

  expect(inst.wires).toEqual(["anthropic", "chat", "responses"]);
  expect(inst.piWires).toEqual(["anthropic"]);
  expect(instanceToV2(inst, TYPES.tm).wires).toEqual(["anthropic"]);
});

test("pi_wires rejects wires not enabled on the instance and empty arrays", () => {
  expect(() => normalizeV3Instances({
    version: 3,
    instances: {
      gz: {
        type: "tm",
        base_url: "https://token.gzlangze.cn",
        secret_key_name: "gz",
        wires: ["anthropic"],
        pi_wires: ["responses"],
      },
    },
  }, TYPES)).toThrow(/pi_wires: responses is not enabled in instance wires/);

  expect(() => normalizeV3Instances({
    version: 3,
    instances: {
      gz: {
        type: "tm",
        base_url: "https://token.gzlangze.cn",
        secret_key_name: "gz",
        wires: ["anthropic"],
        pi_wires: [],
      },
    },
  }, TYPES)).toThrow(/pi_wires: must not be empty/);
});
