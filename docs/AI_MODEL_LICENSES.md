# Open-weight model licenses — Crevia 2.0 model catalog (022 → re-checked 023)

Checked against official sources on **2026-12-31**; `deepseek-ai/DeepSeek-R1-Distill-Qwen-7B` **re-checked on 2027-01-01** (023). This is a summary for the admin catalog, **not legal advice** — read the license shipped with the weights before commercial use.
The same rows are seeded in `ai_model_catalog` (updated by `023_ai_full_archive_restore.sql`) and exported to `data/ai-model-catalog.json`. `license_verified = false` means a point still needs confirmation.

## Summary table (commercial use · redistribution · attribution)

| Model (`model_id`) | Family | Params | License | Commercial use (summary) | Redistribution · attribution conditions | Runtimes | Verified |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `Qwen/Qwen3-8B` | Qwen | 8.2B | Apache License 2.0 | Allowed, no user threshold; keep license notice | Ship the Apache 2.0 LICENSE/NOTICE + attribution; state changes if modified; no trademark grant | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `Qwen/Qwen3-14B` | Qwen | 14.8B | Apache License 2.0 | Allowed, no user threshold | Same as above | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `Qwen/Qwen3-32B` | Qwen | 32.8B | Apache License 2.0 | Allowed, no user threshold | Same as above | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `Qwen/Qwen3-30B-A3B` (MoE 3.3B active) | Qwen | 30.5B | Apache License 2.0 | Allowed, no user threshold | Same as above | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `meta-llama/Llama-3.1-8B-Instruct` | Llama | 8.0B | Llama 3.1 Community License | Allowed; **>700M monthly active users** (at release date) needs a separate Meta license; display "Built with Llama" | Retain attribution notice; comply with Acceptable Use Policy; derivative model names must start with "Llama"; community license is **not** OSI open source | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `meta-llama/Llama-3.3-70B-Instruct` | Llama | 70.6B | Llama 3.3 Community License | Same 700M MAU clause + AUP + "Built with Llama" | Same redistribution conditions as Llama 3.1 | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `mistralai/Mistral-7B-Instruct-v0.3` | Mistral | 7.2B | Apache License 2.0 | Allowed, no user threshold | Ship Apache 2.0 LICENSE/NOTICE; attribution; no trademark grant | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `mistralai/Mistral-Small-3.2-24B-Instruct-2506` | Mistral | 24B | Apache License 2.0 | Allowed, no user threshold | Same as above | ollama · llama.cpp · vLLM | ✅ 2026-12-31 |
| `deepseek-ai/DeepSeek-R1-Distill-Qwen-7B` | DeepSeek | 7.6B | **MIT** (weights · repo LICENSE) — base Qwen2.5-Math-7B (Apache 2.0) | **Allowed** — commercial use, modification, redistribution (MIT) | Keep the **MIT copyright notice** (Copyright (c) 2023 DeepSeek) **and** the upstream **Apache 2.0** notice of Qwen2.5-Math-7B when redistributing | ollama · llama.cpp · vLLM | ✅ **2027-01-01 재확인** |
| `deepseek-ai/DeepSeek-R1` (671B MoE 37B active) | DeepSeek | 671B | MIT | Allowed (code + weights) | Keep MIT notice | vLLM · llama.cpp | ✅ 2026-12-31 |
| `deepseek-ai/DeepSeek-V3` (671B MoE 37B active) | DeepSeek | 671B | DeepSeek License Agreement v1.0 (weights) · MIT (code) | Allowed incl. hosting, but **use-based restrictions in Attachment A** must be passed to downstream users | Include the license; pass Attachment A restrictions (lawful use, no military use, no harm to minors, no disinformation, no PII misuse…) to recipients | vLLM | ✅ 2026-12-31 |

## DeepSeek-R1-Distill-Qwen-7B — 2027-01-01 re-check (023)

The 022 note ("repo LICENSE and model card disagree") is **resolved**:

| Source | What it says (checked 2027-01-01) |
| --- | --- |
| Repository `LICENSE` — https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-7B/blob/main/LICENSE (raw fetched) | `MIT License · Copyright (c) 2023 DeepSeek` — full MIT text (use, copy, modify, merge, publish, distribute, sublicense, sell; keep the copyright + permission notice) |
| Official model card §7 License — https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-7B | "This code repository and the model weights are licensed under the MIT License. DeepSeek-R1 series support commercial use, allow for any modifications and derivative works, including … distillation for training other LLMs." It then notes the Distill-Qwen checkpoints "are derived from Qwen-2.5 series, which are originally licensed under Apache 2.0 License, and now finetuned with 800k samples curated with DeepSeek-R1." |
| Base model `Qwen/Qwen2.5-Math-7B` LICENSE — https://huggingface.co/Qwen/Qwen2.5-Math-7B/blob/main/LICENSE | Apache License 2.0 text (the base checkpoint is Apache 2.0) |

**Reading:** the MIT notice governs DeepSeek's released code + weights; the Apache 2.0 statement is the **upstream heritage** of the Qwen2.5-Math-7B base, not a competing license for the distill. Both statements can be satisfied together: redistribute with the MIT notice **and** the Apache 2.0 notice of the base. Commercial use, modification and redistribution are allowed. → `ai_model_catalog.license_verified = true`, `license_checked_at = 2027-01-01`.
(Caution kept on record: this is a summary of public notices, not legal advice — confirm with counsel before a commercial redistribution.)

## Notes per family (sources)

### Qwen (Alibaba)
- `QwenLM/Qwen3` README: "All our open-weight models are licensed under Apache 2.0." — https://github.com/QwenLM/Qwen3
- Per-checkpoint license files (e.g. https://huggingface.co/Qwen/Qwen3-32B/blob/main/LICENSE) carry the Apache 2.0 text (Copyright 2024 Alibaba Cloud).
- Apache 2.0: commercial use allowed, no user threshold; keep the license/attribution notices; state modified files; no trademark grant.

### Llama (Meta)
- Llama 3.3 Community License Agreement — https://dev.meta.ai/llama/llama3_3/license
- Llama 3.1 Community License Agreement — https://dev.meta.ai/llama/llama3_1/license
- Llama 4 Community License Agreement (effective 2025-04-05) — https://dev.meta.ai/llama/llama4/license
- Key clauses: royalty-free license to use/copy/modify/distribute; show "Built with Llama"; retain the attribution notice; comply with the Acceptable Use Policy; **Section 2 Additional Commercial Terms** — if the products' monthly active users exceeded **700 million** in the calendar month before the version release date (Llama 3.3: 2024-12-06), a separate license from Meta is required; derivative model names must begin with "Llama".
- Community license — **not** an OSI open-source license.

### Mistral
- Help Center "Under which license are Mistral's open models available?" (2026-08-12) — https://help.mistral.ai/en/articles/347393-under-which-license-are-mistral-s-open-models-available : most open models under **Apache 2.0**; some under a **Modified MIT** (companies over **$20M monthly revenue** need a commercial license or Mistral Studio).
- `Mistral-7B-Instruct-v0.3` and `Mistral-Small-3.2-24B-Instruct-2506` model cards list Apache 2.0 (per-checkpoint listing: https://openweightlicenses.com/family/mistral).
- Older Mistral Large 2 (24.07/24.11) and Mistral Small Instruct 2409 use the **Mistral AI Research License** (research only) — not included in the catalog. Models such as Codestral (MNPL) are non-production — not included.

### DeepSeek
- `deepseek-ai/DeepSeek-R1` — repository LICENSE is MIT; model card §7: "This code repository and the model weights are licensed under the MIT License" — https://github.com/deepseek-ai/DeepSeek-R1
- `deepseek-ai/DeepSeek-V3` — code MIT (`LICENSE-CODE`), **weights under the DeepSeek License Agreement v1.0 (23 Oct 2023)** (`LICENSE-MODEL`) — https://github.com/deepseek-ai/DeepSeek-V3/blob/main/LICENSE-MODEL . Commercial use and SaaS hosting allowed; redistribution must include the license and carry **Attachment A use-based restrictions** (no unlawful use, no military use, no exploitation of minors, no deliberately false information, no unauthorized PII, no defamation/harassment, no fully automated decisions affecting legal rights, no discriminatory use).
- `deepseek-ai/DeepSeek-R1-Distill-Qwen-7B` — repo LICENSE = MIT (Copyright (c) 2023 DeepSeek); model card §7 = MIT for code + weights, base Qwen2.5-Math-7B Apache 2.0. Re-checked 2027-01-01 → `license_verified = true` (see section above).

## Quantization & memory (rough estimates — not measurements)

Rule of thumb used for the catalog: weights + small overhead at ~0.6 bytes/param for `Q4_K_M`, ~1.05 for `Q8_0`, ~2.1 for `BF16`, plus KV-cache/RAM headroom (E.g. Qwen3-8B: Q4_K_M ≈ 5.5 GB VRAM / 8 GB RAM, Q8_0 ≈ 9 GB, BF16 ≈ 17 GB; Llama 3.3 70B: Q4_K_M ≈ 40 GB VRAM — 2×24 GB GPUs or one 48 GB+ GPU; DeepSeek-V3/R1 671B: 400 GB+ — multi-GPU/server only). Treat as planning numbers only; measure on the target host. These are **estimates**, not measured values (measurement_type: `mock_simulated` for planning numbers, never reported as real measurements).

## Items still to confirm (확인 필요)
- Any model not listed here (new releases after 2027-01-01) — re-check its model card before adding it to the catalog.
- Whether a commercial redistribution will be done publicly (then include the full license texts and NOTICE files in the distribution) — confirm with counsel.
- This summary is not legal advice; licenses checked are a snapshot of official sources on the dates above.
