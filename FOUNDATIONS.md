# Foundational books

The engine creates `foundational documents` under the local user's engine home. All of that user's workspaces share these books. Put engagement files in the workspace's own `documents/` folder instead. A book describes a method or supplies a comparison; it does not establish what is true of the client.

## Build a source-linked concept tree

Every foundational book requires a persistent Book Tree. Run `foundations sync` before extracting methods. A `ready` book has an indexed source tree. Check `usable_concepts` separately to see how many ideas have current citations. The engine checks the root, parent links, and passage coverage on intake and reuse.

### Resume a review

`sync` and `consult next` show each book’s next action. A book can have usable concepts while another packet still needs review.

- `prepare-packet`: choose a section from the outline and prepare it.
- `inspect-other-packets`: the reviewed packets yielded no concepts. Follow the packet’s next offset or select another section.
- `resolve-review`: use the unit and offset in `review.pending` to reopen a held packet. Resubmit the candidates to obtain a current comparison token.
- `select-concepts`: check which ideas apply to the decision.
- `retry-source` or `check-citations`: inspect the original and run `foundations sync --retry`. After a failed tree check, retry rebuilds that edition’s index from the original. It also retries books with invalid citations. If citations still fail, review the source again. The engine withholds invalid concepts.

`prepare` reports the latest packet outcome in `review_status`: `unreviewed`, `empty`, `held`, or `stored`. Counts describe reviewed packets for the current edition. Earlier extractions can have valid concepts without packet receipts. An empty submission records the outcome of that review and preserves previously stored concepts.

### Read the source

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

New EPUB and PDF packets can include `reading_units` on each passage. These numbers group passages for reading within one edition. Keep using the packet's numbered passages when you submit factoids. Older packets can omit the field.

## Inspect a diagram or spread

Use [the parser environment](GETTING-STARTED.md#enable-book-tree) from the repository root. For example, inspect physical pages 2 and 3 of a PDF with at least three pages. Choose a new output directory in a private location outside the checkout.

```sh
"$KE_PARSER_PYTHON" -m knowledge_engine.engines visual "$HOME/report.pdf" "$HOME/report-review" --pages 2-3
```

Count from the first PDF page, including the cover. Select up to 100 pages. The reader pairs even left pages with odd right pages by default. Add `--left odd` if the layout starts on an odd left page.

Open the PNG images alongside `review.json`. Check proposed links between text and figures against captions, arrows, and labels. Inspect `missing_text_pages` for pages that may need OCR. Record the source edition and page when reporting a visual observation.

The bundle starts as `unreviewed`. It stays separate from the concept tree and workspace ledger. Keep the whole directory private: `tree.json` includes the full source tree even when you select only two pages.

The numbered-passage method is adapted from [Factoid](https://github.com/Endgame-Labs/factoid/tree/185a7a12e7616a15150f95916f010c291753eb6e), MIT, Endgame Labs, Inc. The native engine implements its own book hierarchy, storage, and consulting interface. See the [consulting quick start](README.md) for engagement work.