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

## How Book Tree reads a source

When the engine processes an EPUB or PDF, it groups related passages into reading units. The agent can follow a method across several paragraphs and still cite the passage that states a condition or exception. Existing citations keep their original source locations.

Suppose a process diagram shows that urgent invoices bypass a second approval. If the surrounding text leaves that out, ask the agent to [inspect the PDF pages](FOUNDATIONS.md#inspect-a-diagram-or-spread) and check the arrows and labels against the original. Page images are an optional review step. The agent still needs the client's records to establish which route an invoice took.

If you already use the PDF or EPUB reader, [update the parser packages](GETTING-STARTED.md#enable-book-tree) before the next import. Plain text and spreadsheet exports still work without Python.

## From a workspace to a consultant

Bring the frameworks you trust in a readable source format. The agent can choose or combine useful parts, explain where they apply, and test them against the case. An invoice backlog and a capacity problem can call for different methods, even in the same business.

The agent can improve its practice from one engagement to the next. It already carries confirmed working preferences forward. It can also propose a more general lesson after checking a result. If you approve a lesson for reuse, you can add a version without client details to your foundational library. A later engagement can draw on it when the same conditions apply and check whether it still helps. Today the host agent and user manage that review; the engine provides the source links and work records.

The aim is a consultant you can return to: one that compares explanations, proposes a check that could change your mind, and follows up to see whether the decision helped.

## Start with one real question

Run the [first engagement walkthrough](GETTING-STARTED.md) with synthetic data before you bring client files.
Ask your agent to set up or reopen the workspace and tell you where to put your case files and reference material. Then give it a decision you need to make. For example:

> Where do our invoices get stuck, and what should we try first? Use our approval policy and the last three months of invoice records. Draw on a framework from my library if it fits. Show me the evidence for each explanation and suggest one check before we change the process.

Ask the agent to show you its approach before it starts. If it assumes that all invoices follow the same approval path, ask it to check whether urgent invoices follow a different one. When you have a result, decide together what to try and how you’ll tell whether it helped. The workspace keeps the approach, cited evidence, and check results for your next conversation.

Before you store client work, rehearse [offline backup and restore](RECOVERY.md) with the synthetic engagement.


## Licence and verification

Project source is available under the [MIT License](LICENSE.txt). See [third-party notices](NOTICE.txt) and [release checks](RELEASING.md) for attribution, build instructions, and tests.
