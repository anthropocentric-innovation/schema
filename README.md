# schema

Describe the output you want in plain English. schema generates a prompt and a GBNF grammar you can test in your browser and save as an MCP tool or an OpenAI-compatible model.

![The triage editor classifies a request to simplify GBNF grammars as a feature request and returns valid JSON.](docs/schema.png)

## Quick start

Run the prebuilt Linux x86-64 image with **Podman** or **Docker** (replace `podman` with `docker`):

```bash
podman run --rm --pull=always -p 127.0.0.1:8000:8000 -v schema-data:/data \
  ghcr.io/anthropocentric-innovation/schema:latest
```

<details>
<summary>Build from source instead</summary>

```bash
git clone https://github.com/anthropocentric-innovation/schema.git
cd schema
podman build -t schema .
podman run -p 127.0.0.1:8000:8000 -v schema-data:/data schema
```

For **Docker**, use `docker build -f Containerfile -t schema .` and replace `podman run` with `docker run`.

</details>

Open [schema](http://127.0.0.1:8000). The `schema-data` volume keeps your schemas and settings across container replacements and upgrades. Use the same `-v schema-data:/data` flag each time.

**Generating and running schemas currently requires a [llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server).** We're working on more backends for generating prompts and grammars.

Set the `local` backend to your server URL without `/v1`. For a server running on your computer, use `http://host.containers.internal:8080` with Podman or `http://host.docker.internal:8080` with Docker.

Select your model and try `triage`, or describe your own task and click **Generate**.

You can use a schema in two ways:

- **MCP:** Connect your client to `http://127.0.0.1:8000/mcp` using Streamable HTTP. Each schema appears as a tool with its name and description.
- **OpenAI-compatible API:** Set the base URL to `http://127.0.0.1:8000/v1` and use the schema ID, such as `triage`, as the model name.

## Why schema?

GBNF grammars are one of the best reasons to run a model locally, and we think they're worth using more often. With llama.cpp, you get to decide which tokens the model can generate. Most hosted APIs don't give you that much control.

Say you want to classify software issues. For “The editor crashes when I save,” you want `{"label":"bug"}` and nothing else. You could ask the model for JSON, check its answer in code and retry if it adds a paragraph explaining itself. Or you could use a grammar to rule out that extra paragraph before the model writes it.

schema lets you describe those rules in plain English, try them on real examples and reuse them anywhere you call the model. The same model you already use for local coding can also extract contacts, choose a color palette or open every reply with a joke.

## What's GBNF?

[GBNF (GGML Backus–Naur Form)](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md) is the notation [llama.cpp](https://github.com/ggml-org/llama.cpp) uses to describe what text a model can generate. Here's the grammar for the included `triage` example:

```gbnf
root ::= "{\"label\":\"" label "\"}"
label ::= "bug" | "feature" | "question"
```

The first rule defines the JSON object. The second gives the model three labels to choose from. As the model writes, llama.cpp filters out tokens that would break those rules. The prompt helps the model pick the right label.

Now imagine writing the rules for a list of contacts with names, email addresses and optional phone numbers. What happens when a name contains quotation marks? What if the list is empty?

**Writing grammars by hand is ugly and complicated. This is why schema exists**

## What else can you do with schema?

Try describing one of these tasks in the editor:

- **Ban specific phrases.** Rewrite release notes without ever using a capital `I` followed by a space. That rules out `I think` and `I cannot` anywhere in the output, while still allowing words like `Install`.
- **Check how consistently the model answers.** Ask “Does this review mention a delivery delay?” and use `root ::= "true" | "false"`. Run the same review 20 times with different random seeds. 
- **Start every reply with a joke.** Give the grammar a few one-liners to choose from, then require a blank line and the answer. If you'd rather let the model improvise, require a `Joke:` line followed by `Reply:` and leave the comedy to the prompt.
- **Write commit messages.** Turn a diff into one line starting with `feat:`, `fix:` or `docs:`. For example: `fix: preserve filters when switching tabs`.
- **Generate a color palette.** Ask for “a rainy afternoon in Tokyo” and get exactly three hex colors your app can use directly: `["#263447","#708CA1","#FF719A"]`.
- **Build a branching story.** End each scene with exactly two choices labeled `A)` and `B)`. Your game can turn those lines into buttons without guessing where the story ends.

See the [grammar guide](docs/grammars.md) for the syntax and a contact extraction example.

---

schema is a project from [Anthropocentric Innovation](https://anthropocentric-innovation.org) · [MIT License](LICENSE)


## Donate
Mouse wheel broke during development so here's a ko-fi link:
[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/T7A52CL69Q)
