# Your first consulting engagement

Start with a synthetic invoice backlog. You will turn one reference passage into a method, cite a separate case file, save an approach, and return to the result. No client documents, Python packages, or model service are needed for this exercise.

## Set up the CLI

From the repository root, use Node.js 26 and a C/C++ toolchain:

```sh
(cd native && npm ci)
node native/workspace-cli.ts doctor
```

Look for `core.sqlite_fts: true`. Optional parser status is separate. If the CLI fails to start, check the Node version and the dependency build in [Release checks](RELEASING.md). For PDF, EPUB, or Office intake, see the [parser setup](ARCHITECTURE.md#prepare-and-manage-source-files). An import check is not a document conversion test.

## Run the example

Run the block from the repository root in a POSIX shell. It creates a fresh temporary engine home and leaves it available for inspection. Each engagement command uses the project ID returned by `create`.

```sh
(
set -eu
unset KNOWLEDGE_PROJECT KE_PARSER_PYTHON
DEMO=$(mktemp -d "${TMPDIR:-/tmp}/ke-demo.XXXXXXXX")
DEMO=$(cd -P "$DEMO" && pwd -P)
ke() { node native/workspace-cli.ts --home "$DEMO/engine" "$@"; }
field() {
  node --input-type=module -e 'import fs from "node:fs"; const [file,...keys]=process.argv.slice(1); console.log(keys.reduce((v,k)=>v[k],JSON.parse(fs.readFileSync(file,"utf8"))))' "$@"
}

ke doctor
ke create "Invoice approval example" --purpose "Decide where to check for approval delays" > "$DEMO/project.json"
PROJECT=$(field "$DEMO/project.json" id)
METHODS=$(field "$DEMO/project.json" foundational_folder)
DOCUMENTS=$(field "$DEMO/project.json" document_folder)

printf '# Queue tracing\n\nCompare wait times at each handoff before changing approval policy.\n' > "$METHODS/queue-tracing.md"
printf '# Synthetic invoice log\n\nThree invoices waited two days for second approval.\n' > "$DOCUMENTS/invoice-log.md"

ke foundations sync > "$DEMO/library.json"
BOOK=$(field "$DEMO/library.json" books 0 book)
ke foundations outline "$BOOK" > "$DEMO/outline.json"
UNIT=$(field "$DEMO/outline.json" nodes 0 id)
ke foundations prepare "$BOOK" "$UNIT" > "$DEMO/packet.json"
node --input-type=module - "$DEMO" <<'JS'
import fs from 'node:fs';
const dir = process.argv[2];
const packet = JSON.parse(fs.readFileSync(dir + '/packet.json', 'utf8'));
const passage = packet.passages.find(p => p.text.includes('Compare wait times'));
fs.writeFileSync(dir + '/method.json', JSON.stringify({
  packet: packet.packet,
  factoids: [{
    kind: 'method',
    statement: 'Compare wait times at handoffs before changing the policy.',
    scope: 'Use when timestamps can distinguish handoff delays.',
    passages: [passage.number]
  }]
}));
JS
ke foundations complete "$BOOK" "$UNIT" --file "$DEMO/method.json" > "$DEMO/method-result.json"

ke documents "$PROJECT" sync
ke run "$PROJECT" data search "invoices" > "$DEMO/search.json"
ke run "$PROJECT" consult next > "$DEMO/next.json"
node --input-type=module - "$DEMO" <<'JS'
import fs from 'node:fs';
const dir = process.argv[2];
const read = name => JSON.parse(fs.readFileSync(dir + '/' + name + '.json', 'utf8'));
const write = (name, value) => fs.writeFileSync(dir + '/' + name + '.json', JSON.stringify(value));
const {book, version, passage} = read('search').matches[0];
const ref = {book, version, passage};
write('ref', ref);
write('plan', {
  approach: 'Check the second approval handoff before changing policy.',
  foundations: [{id: read('method-result').stored[0], application: 'Use queue tracing to decide what to measure.'}],
  workspace_refs: [ref],
  steps: [{action: 'Check the synthetic log', output: 'Observed delay', check: 'Read the cited passage and compare it with the result.'}]
});
write('result', {
  result: 'Three invoices waited two days for second approval.',
  check_result: 'The cited passage supports the count and wait time. It does not establish the cause.',
  workspace_refs: [ref]
});
JS
ke run "$PROJECT" data read --file "$DEMO/ref.json"
ke run "$PROJECT" consult plan --expected "$(field "$DEMO/next.json" revision)" --file "$DEMO/plan.json" > "$DEMO/planned.json"
ke run "$PROJECT" consult record --expected "$(field "$DEMO/planned.json" revision)" --file "$DEMO/result.json"
ke run "$PROJECT" consult next
printf '\nExample files: %s\n' "$DEMO"
)
```

The final command should report `review-results`. The foundational passage supports the choice of method; the invoice log supports the observation. Neither establishes why the delay occurred. Delete the printed temporary directory after you finish inspecting the example.

For a real engagement, begin with the [agent operating guide](ARCHITECTURE.md). Keep client evidence in its own workspace and keep only general, non-confidential methods in the shared foundational library.
