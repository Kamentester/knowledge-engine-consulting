# Foundational books

The engine creates `foundational documents` under the local user's engine home. All of that user's workspaces share these books. Put engagement files in the workspace's own `documents/` folder instead. A book describes a method or supplies a comparison; it does not establish what is true of the client.

## Build a source-linked concept tree

Put regular EPUB, PDF, Markdown, or TXT originals directly in `foundational documents`. The engine ignores links and subfolders. It uses the EPUB navigation tree, available PDF structure, or Markdown headings as the outline. Plain text can have a document root without chapters. `sync` reports parse failures, including PDFs that require OCR. Use `sync --retry` after fixing a parser problem.

```sh
node workspace-cli.ts foundations folder
node workspace-cli.ts foundations sync
node workspace-cli.ts foundations outline BOOK
node workspace-cli.ts foundations prepare BOOK SECTION
node workspace-cli.ts foundations complete BOOK SECTION --file FACTOIDS.json
node workspace-cli.ts foundations tree BOOK
```

Use the book and section IDs from `sync` and `outline`. `prepare` returns a bounded, numbered packet of source passages. The host agent reads the passages and proposes concepts, such as a method, condition, or caveat. Submit `{packet, factoids}` as JSON. Each factoid has `kind`, `statement`, `scope`, and a `passages` array of passage numbers. Follow `next_offset` and use the same `--offset` for the corresponding `prepare` and `complete` commands. An empty `factoids` array can mean the page has no useful concepts.

The engine attaches exact passage text and source locators. It places each factoid under the closest section that contains its cited passages. Use `tree` to inspect the outline and attached factoids, `search QUERY` to find relevant ideas, and `get FACTOID` to check full quotations. A source link establishes provenance. The agent still checks whether the source supports the factoid and whether the idea applies to this engagement. Factoid extraction uses the host agent; the engine does not start a model service.

Replacing or removing a book withdraws its old factoids from selection. The engine asks for a revision of an approach that used them. Workspace disposal leaves the foundational library in place.

The numbered-passage method is adapted from [Factoid](https://github.com/Endgame-Labs/factoid/tree/185a7a12e7616a15150f95916f010c291753eb6e), MIT, Endgame Labs, Inc. The native engine implements its own book hierarchy, storage, and consulting interface. See the [consulting quick start](README.md) for engagement work.