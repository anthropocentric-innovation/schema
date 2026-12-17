# Grammars (GBNF)

A *grammar* constrains what a model is allowed to output. Instead of hoping the
model returns well-formed text, a grammar makes malformed text impossible: the
sampler only ever emits tokens that keep the output inside the language the
grammar defines. In this project each schema carries one GBNF grammar inline, and
the gateway passes it to llama.cpp as the `grammar` field of a chat completion.

GBNF ("GGML BNF") is llama.cpp's extension of Backus-Naur Form. The authoritative
reference is the upstream
[GBNF guide](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md);
this is the working summary for this codebase.

## The shape of a grammar

A grammar is a list of *production rules*. Each rule gives a name (a dashed
lowercase word, the *non-terminal*) and the sequences it expands to:

```
root ::= "root expression" ( "|" "alternative" )*
```

- `root` is special: it is always the entry point, and it must match the whole output.
- **Terminals** are literals in double quotes (`"1. "`, `"O-O"`) or character
  ranges (`[1-9]`, `[NBKQR]`). Ranges negate with `^`: `[^\n]` is "any char but a
  newline".
- **Sequences** are ordered; **alternatives** use `|`; `()` groups.
- **Repetition**: `*` (zero or more), `+` (one or more), `?` (optional), and the
  counted forms `{m}`, `{m,}`, `{m,n}`.
- **Comments** start with `#`; newlines between rules and inside `()` are allowed.
- **Tokens** (`<token>` or `<[id]>`) match whole tokenizer tokens rather than
  characters — useful for special tokens such as end-of-thinking markers.

## Why the generator pins the syntax

Models can drift towards other grammar dialects (`:=`, `<-`) or produce malformed
character classes. The GBNF generator checks that a grammar string is present;
it does not currently parse or validate that grammar against the target runtime.
Test generated grammars with the intended llama.cpp version before using them.
The target-specific prompt lives in `backend/generator_prompts/gbnf.md`.

## Performance gotcha

Chained optionals (`x? x? x? … x?`) sample extremely slowly. Prefer the counted
form `x{0,N}`. This is the single most common way a generated grammar becomes
unusably slow.

## Using grammars elsewhere

- **llama-server / this gateway**: the `grammar` body field on completion endpoints.
- **llama-cli / llama-completion**: `--grammar` / `--grammar-file`.
- **Validating a grammar**: `llama-gbnf-validator`, or simply run a one-token
  completion under it and check for a 400.
- **JSON Schema → GBNF**: llama.cpp can convert a subset of JSON Schema ahead of
  time or per request (`json_schema` body field, `response_format`, or `-j`).
  The schema only constrains output; the model never sees it, so describe the
  expected structure in the prompt as well.

## Example

A grammar that forces a JSON array of `{name, email}` objects:

```
root ::= "[" ws item ("," ws item)* "]"
item ::= "{" ws "\"name\"" ws ":" ws string ws "," ws "\"email\"" ws ":" ws string ws "}"
string ::= "\"" [^"\\\x00-\x1F]* "\""
ws ::= [ \t\n]*
```
