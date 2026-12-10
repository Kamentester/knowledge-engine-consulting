# Knowledge Engine

**A local workspace for building the management consultant you want to work with.**

Suppose invoices keep getting paid late. You have an approval policy, an export of overdue invoices, and a book that suggests how to find a bottleneck. The book can help you decide where to look. The policy tells you how approvals are meant to work. The export helps you check what actually happened. A useful consultant keeps those answers separate, shows you where each came from, and tells you what to check before you change the process.

Knowledge Engine gives an AI agent a place to do that work with you. It organises source material, ties findings to passages you can inspect, and records the approach and the results so the next session can pick up the work. You choose the question and own the decision.

## Three kinds of knowledge

| What you bring | What the agent can do with it |
| --- | --- |
| **Your books and reference material** | Find methods and ideas in your [foundational library](FOUNDATIONS.md). The agent can extract short, reusable ideas linked to exact passages, so you can check when a method applies. Workspaces under the same engine home share this library. |
| **The facts of this engagement** | Search the workspace’s own documents, open the relevant section, and cite the exact passage and version. When a cited source changes, the engine flags the affected approach for revision. |
| **How you work** | Read your [private working model](USER-MODEL.md) for preferences about evidence, reviews, and deliverables. The agent can propose an update after a correction or recurring observation. Only changes you approve become active across your local workspaces. |

Your documents and saved preferences live in the local engine home. The package contains neither and requires no hosted model service for local storage or search. If you connect an agent that uses a hosted model, check what that agent sends to its provider.
> **If you’re an AI agent, [read the agent operating guide instead](ARCHITECTURE.md).**

## From a workspace to a consultant

Bring the frameworks you trust in a readable source format. The agent can choose or combine useful parts, explain where they apply, and test them against the case. An invoice backlog and a capacity problem can call for different methods, even in the same business.

The agent can improve its practice from one engagement to the next. It already carries confirmed working preferences forward. It can also propose a more general lesson after checking a result. If you approve a lesson for reuse, you can add a version without client details to your foundational library. A later engagement can draw on it when the same conditions apply and check whether it still helps. Today the host agent and user manage that review; the engine provides the source links and work records.

The aim is a consultant you can return to: one that compares explanations, proposes a check that could change your mind, and follows up to see whether the decision helped.

## Start with one real question

Give your agent a decision you need to make and the material you already have. For example:

> Where do our invoices get stuck, and what should we try first? Use our approval policy and the last three months of invoice records. Draw on a framework from my library if it fits. Show me the evidence for each explanation and suggest one check before we change the process.

Ask the agent to show you its approach before it starts. If it assumes that all invoices follow the same approval path, ask it to check whether urgent invoices follow a different one. When you have a result, decide together what to try and how you’ll tell whether it helped. The workspace keeps the approach, cited evidence, and check results for your next conversation.

## Set up the workspace

Use Node.js 26 and a C/C++ build toolchain on macOS or Linux. From the repository root:

```sh
cd native
npm ci
node workspace-cli.ts create 'Invoice operations' --purpose 'Find where approvals stall'
node workspace-cli.ts show PROJECT
```

Replace `PROJECT` with the ID returned by `create`. Put your engagement files directly in the reported `document_folder` and your reference books in `foundational_folder`. Set `KNOWLEDGE_ENGINE_HOME` if you want to choose where the engine stores local data.

```sh
node workspace-cli.ts documents PROJECT sync
node workspace-cli.ts run PROJECT data search approvals
```


## Licence and verification

Project source is available under the [MIT License](LICENSE.txt). See [third-party notices](NOTICE.txt) and [release checks](RELEASING.md) for attribution, build instructions, and tests.
