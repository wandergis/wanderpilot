# Provider presets

Ready-made provider entries, so adding one is "pick a service, paste a key"
instead of "know a base URL, a wire protocol, model ids and their context
windows". The catalog lives in `plugins/builtin/providers/presets.mjs`.

## What the names actually mean

Getting these wrong once already produced a preset called "Alibaba Model
Studio", which read as a fourth product. The real layering is:

```
Alibaba Cloud
└── 百炼 / Model Studio        ← the platform (English name is the same product)
    ├── pay-as-you-go          metered per token, the default
    ├── Coding Plan            fixed monthly call quota
    └── Token Plan             monthly credits
```

`dashscope` in the host names (`dashscope.aliyuncs.com`) is the older API
service brand, DashScope / 灵积, which merged into 百炼. The env var is still
`DASHSCOPE_API_KEY`. So the hosts keep a name the product no longer uses — that
is a legacy artifact, not a separate product.

Which means: **"Model Studio" is the platform, never one of its plans.** Each
preset below is named after its payment method, because that is the thing that
decides the base URL.

## Why one preset per endpoint, not one per product

The three payment methods share a platform, a console and a model catalog, yet
each has its own base URL and its own key scope. The keys are indistinguishable
by prefix — both subscription plans issue `sk-sp-…` — so the base URL is the
only thing separating them:

| Preset | Base URL | Key |
|---|---|---|
| `alibaba-coding-plan` | `https://coding.dashscope.aliyuncs.com/v1` | `sk-sp-…` |
| `alibaba-token-plan` | `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` | `sk-sp-…` |
| `alibaba-payg` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `sk-…` |

A dropdown inside one preset would let a user pair the wrong key with the wrong
URL and get an opaque 401 — or, worse, silently bill pay-as-you-go. Three
presets make the pairing explicit.

Zhipu has the same shape (mainland vs `z.ai`, standard vs coding-plan keys),
which is why it also gets four entries rather than one.

## Model limits are per endpoint, never shared

The same model id has different limits depending on who serves it:

| Model | Zhipu's own API | Alibaba Token Plan |
|---|---|---|
| `glm-5.3` | 1M ctx / 128k out | 202,752 ctx / **16,384** out |

So `presets.mjs` repeats the numbers on each preset instead of keeping one
global model table. A shared table would silently truncate output on the
Alibaba side.

## Traps encoded in the presets

1. **`/v1` placement is not uniform.** Alibaba needs it
   (`/compatible-mode/v1`); DeepSeek's documented base has none
   (`https://api.deepseek.com`); Zhipu uses `v4` for chat but `v1` for Responses.
2. **Anthropic base URLs stop before `/v1`.** Anthropic SDKs append
   `/v1/messages` themselves, so `.../anthropic/v1` would become `/v1/v1`.
   The test suite asserts this.
3. **Zhipu no longer requires JWT.** A plain `Authorization: Bearer <key>`
   works. The old `id.secret` + HS256 signing flow is optional and breaks on
   new non-`id.secret` keys, so presets never use it.
4. **`deepseek-chat` / `deepseek-reasoner` are retired** (2026). The current
   ids are `deepseek-flash` and `deepseek-v4-pro`. A test fails if the retired
   ids ever come back.
5. **GLM's 1M context is an id suffix.** In the coding plan you must request
   `glm-5.3[1m]`; without it the window is smaller. Both forms ship as separate
   models rather than one model with a hidden flag.
6. **Subscription plans are licensed for interactive tools.** Alibaba's Coding
   Plan and Token Plan terms forbid backend/automated API use, and Zhipu
   enforces it against unlisted tools. The picker shows this in the preset note
   so it is not a surprise discovered later.

## Adding a preset

Append to `PRESETS` with `group` set to the vendor section it belongs in. The
test suite enforces the invariants that matter:

- every preset passes `normalizeProvider` unchanged (it must save with only a
  key filled in),
- `api` is one of `PROTOCOLS`,
- ids are unique, each preset has models, model ids are not duplicated,
- Alibaba's three payment methods stay on three distinct URLs,
- no retired DeepSeek ids, no `/v1` on Anthropic base URLs.

## Sources

- Alibaba: [Base URL overview](https://help.aliyun.com/zh/model-studio/base-url),
  [Coding Plan](https://help.aliyun.com/zh/model-studio/coding-plan),
  [Token Plan (personal)](https://help.aliyun.com/zh/model-studio/token-plan-personal-overview),
  [Anthropic compatibility](https://help.aliyun.com/zh/model-studio/anthropic-api-messages)
- Zhipu: [HTTP API](https://docs.bigmodel.cn/cn/guide/develop/http/introduction),
  [Coding Plan quick start](https://docs.bigmodel.cn/cn/coding-plan/quick-start),
  [model overview](https://docs.bigmodel.cn/cn/guide/start/model-overview),
  [API key types](https://docs.bigmodel.cn/cn/coding-plan/notice/api-key-management)
- DeepSeek: [API docs](https://api-docs.deepseek.com/),
  [models & pricing](https://api-docs.deepseek.com/quick_start/pricing)

Numbers that could not be confirmed from documentation (Zhipu coding-plan
prices, Alibaba per-call credit coefficients) are deliberately absent from the
presets rather than guessed.