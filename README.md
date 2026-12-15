# Knowledge Engine

**Turn your AI agent into a management consultant that learns from working with you.**

You ask your agent why invoices take so long to approve. Within seconds, you have a sensible list of possible causes. Then you spend the rest of the afternoon doing the consulting.

You explain which figures you trust. You pull out a method you’ve used before. You point out that the approval clock keeps running while a supplier looks for missing paperwork. And you ask the question that finally changes the recommendation: how much of that time could an extra approver actually save?

By the end of the afternoon, your agent understands something valuable about how you investigate a business problem. How much of that afternoon will you have to repeat on the next engagement?

Knowledge Engine gives your agent a professional library, a record of its work on each engagement, and a way to learn how you exercise judgement. It can draw on your methods, notice what you repeatedly have to correct, and use what it learns to take more of the initiative next time.

**[Start your first engagement](GETTING-STARTED.md)** · [Agent guide](ARCHITECTURE.md)

## What a better recommendation looks like

Consider a team asking for another approver. In this example, three invoices spent a total of 22 days in the process. The queue report and the event records tell different stories about where that time went.

| Where the invoices waited | Queue report | After checking the events |
| --- | ---: | ---: |
| With an approver | 18 days | 6 days |
| Waiting for documents | 4 days | 16 days |
| **Total** | **22 days** | **22 days** |

On the first reading, you’d look at staffing. Once you account for the missing paperwork, there’s a cheaper experiment worth trying first: check that the documents are complete when an invoice arrives.

Three invoices give you a lead. Before changing the process across the business, you want to know whether the change helps. Your agent can propose following the next 30 invoices from first submission to payment, including those sent back. That last detail matters. Otherwise, the approval queue can look faster while suppliers wait just as long.

## What your agent learns from you

A few weeks later, you’re looking at a service centre that consistently meets its response targets. Customers still complain about long delays.

This time, imagine your agent opens with a question of its own:

> When does the response clock start? Can we compare that with the first time the customer asked for help?

That’s the return on the afternoon you spent together. The agent has learnt something about your standard of evidence. The service centre still deserves an investigation of its own.

Knowledge Engine gives your agent three ways to build that experience.

### Learn your standards

When you correct an assumption, your agent can propose a [working preference](USER-MODEL.md) on its own initiative. In this case: “Before recommending more capacity, check which parts of the customer’s wait the reported measure excludes.”

You decide whether that principle reflects how you work. Once you confirm it, the agent can use it across engagements. A direction that only applies to one client stays with that engagement.

### Build on the methods you trust

Your [professional library](FOUNDATIONS.md) gives the agent access to the books, frameworks, and reference material you use. It can follow an argument across a chapter, cite the passage that limits a method’s use, or [inspect a process diagram](FOUNDATIONS.md#inspect-a-diagram-or-spread) for exceptions.

As you work together, the agent can suggest a lesson worth carrying forward. After reviewing the outcome, you can add a version free of client details to the library. Future engagements can draw on that experience and examine whether the same conditions hold.

### Come back to the consequences

When the next month’s figures arrive, your agent can return to the original recommendation, the evidence behind it, and the result you agreed to measure. Did suppliers get paid sooner? Did the team simply move the delay upstream?

Each engagement has its own records. Findings link to the passages and document versions the agent used. If a cited source changes, the engine flags the affected approach for review. You can follow the reasoning all the way from the first question to the outcome.

## Bring a decision you’re facing

[Set up a workspace](GETTING-STARTED.md) and tell your agent what you need to decide. For example:

> We’re profitable, but cash keeps falling. Before I tighten customer credit, find out where the cash went and what evidence would change your recommendation.

The [two worked cases](native/case-lab.mjs) show how a correction can change the first action even when the totals stay the same.

Your documents and preferences stay in a local engine home. The host agent performs the analysis and proposes lessons. You approve lasting preferences and decide what to reuse. If you use a hosted model, check what your agent sends to its provider. Review [backup and recovery](RECOVERY.md) before bringing in client files.

[PDF and EPUB setup](GETTING-STARTED.md#enable-book-tree) · [Release checks](RELEASING.md) · [MIT licence](LICENSE.txt) · [Third-party notices](NOTICE.txt)
