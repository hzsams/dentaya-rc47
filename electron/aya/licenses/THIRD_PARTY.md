# AYA local inference components

AYA Core, its knowledge records and CAD context integration are DentAYA application components. They do not constitute training a new foundation model.

- **llama.cpp b9380** — ggml-org/llama.cpp, MIT. License: `llama.cpp-MIT.txt`. Official release: https://github.com/ggml-org/llama.cpp/releases/tag/b9380 . Windows CPU archive SHA-256: `cd44b61422671f0565cae98d856a70d55ef10392197a49246671f85bacb50dc3`.
- **Qwen3-1.7B-Q8_0 GGUF** — Qwen Team, Apache-2.0. License: `Qwen3-Apache-2.0.txt`. Official repository: https://huggingface.co/Qwen/Qwen3-1.7B-GGUF . Pinned revision: `90862c4b9d2787eaed51d12237eafdfe7c5f6077`. Model SHA-256: `061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a`.
- **Qwen3.5-4B-Q4_K_M GGUF** — Qwen3.5-4B, quantized and published by Unsloth under Apache-2.0. Experimental evaluation only; the acceptance results to date did not qualify it for the managed installer. The pinned 2,740,937,888-byte file has SHA-256 `00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4`. [Pinned publisher revision](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/tree/e87f176479d0855a907a41277aca2f8ee7a09523)
- **fflate 0.8.3** — 101arrowz, MIT. Used for verified engine archive extraction; package copyright/license is included by the package manager in the desktop dependency.

The native engine and model weights are downloaded on the user's first setup; they are not embedded in the source ZIP. The original engine archive is retained in the user profile. Imported third-party GGUF models retain their own applicable licenses.

Model Center recommends a CPU reply limit using the memory and logical threads reported by the operating system. Lite suggests 512 tokens. Standard suggests 1,024 tokens from 14 GiB RAM and 4 CPU threads. Advanced suggests 1,536 tokens from 28 GiB RAM and 8 CPU threads. Users apply the limit explicitly. All three profiles retain the selected model. A runtime reporting a loaded model still requires reply-quality review.

API reference: https://github.com/ggml-org/llama.cpp/blob/b9380/tools/server/README.md . Installation uses a loopback-only server with authentication; chat data is not sent to the download hosts.
