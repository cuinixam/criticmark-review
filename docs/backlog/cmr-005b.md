---
status: Open
priority: Medium
blocked_by: [CMR-003, CMR-005a]
---

# [CMR-005b] Answer review threads from the folder list

## Summary

As a reviewer, I want to reply to, resolve and settle threads from the folder list, so that I can answer a whole review round without opening each file first.

## Description

CMR-005a lists the threads of all reviews in a folder, read only. With this item the cards in that list have the same actions as in the file view: Reply, Edit, Delete, Resolve, Accept and Reject. Each action works on the file of its card, also when no editor shows it. CMR-003 brings the loading of a source file that no editor shows, so it comes first.

## Scope decisions

- Reply, Edit, Delete, Resolve and Reject change only the `.review` file. Accept also changes the source.
- Out of scope: Add Comment from the folder view.

## What users see

- [ ] **Actions in the folder view.** The cards of the folder list have the same actions as in the file view. Breaks users: no. UAT: yes, by the human: answer a review round over several files from the list. Why nothing existing does it: the actions work only on the active file.

## Acceptance criteria

- [ ] Reply, Edit, Delete, Resolve and Reject on a card write to the `.review` file of that card, also when its source is not open (integration test)
- [ ] Accept on a card changes the source file of that card, also when it is not open before (integration test)
- [ ] `README.md` describes the actions in the folder view (reading)
- [ ] All existing tests continue to pass (`npm test`)

## UAT

- [ ] human: answer threads in several files from the list without opening a file first.

## Questions

1. **Focus after a reply?** In the file view the keyboard goes back to the editor after a reply. The folder view has no editor to go back to. Proposal: the focus stays in the panel, so the next card can be answered right away.
2. **Accept opens the file?** Proposal: Accept in the folder view opens the source first, as CMR-003 does, so the change it makes is visible.
