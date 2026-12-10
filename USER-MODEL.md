# User working model

The engine keeps one private working model per local engine home. It stores brief preferences about communication, deliverables, evidence, review, collaboration, and methods. Consultations use confirmed preferences from this model. The model does not serve as client evidence or give the agent authority. Keep credentials, sensitive personal information, transcripts, and client details out of the model.

## Learn and correct

Have the agent propose a change when an explicit preference, a correction, or a recurring working observation could improve later engagements. Record the reusable preference and a brief basis. Leave one-off directions in the engagement. A pending observation is a hypothesis about the user's preferences, not a confirmed fact.

```sh
node workspace-cli.ts user-model guide
node workspace-cli.ts user-model show
node workspace-cli.ts user-model propose --expected REV --file CHANGE.json
node workspace-cli.ts user-model proposals
node workspace-cli.ts user-model confirm PROPOSAL
```

For a `set` proposal, supply `operation`, `key`, `category`, `preference`, `source`, and `basis`. Use `source` values `user-statement`, `user-correction`, or `working-observation`. The `key` identifies one preference. To revise it, reuse the key. To remove it from the active model, use the `remove` operation with `key`, `source`, and `basis`.

The local operator confirms the exact before-and-after change in an interactive terminal outside a bound workspace. A trusted application can obtain that confirmation through the native host callback. The agent cannot activate a proposal through the consulting command. If another confirmation changes the revision first, inspect the current model and prepare a fresh proposal. Use `discard PROPOSAL` to drop a pending suggestion. `history` reports confirmation receipts without retaining replaced preference text in those receipts.

`consult next` returns current confirmed preferences as attributed context. It does not include pending proposals. Each saved approach names the user model revision in use when the agent proposed it. A preference change does not change the engagement's evidence. Workspace disposal leaves the user model in place.

This design adapts the bounded, separate user memory and inspectable updates of [Hermes Agent](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory). It uses the engine's local storage and explicit review. It does not install Hermes or import its conversation history. See the [consulting quick start](README.md).