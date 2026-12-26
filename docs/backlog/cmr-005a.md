---
status: Open
priority: Medium
related: [CMR-003]
---

# [CMR-005a] List the open reviews of a folder

## Summary

As a reviewer, I want to see the comment threads of every review in a folder in one list, so that I know which files have open threads and can go to them with one click.

## Description

The Threads panel shows only the file in the active editor, so I have to open files one by one to find the open threads.

With this item I right-click a folder in the Explorer and choose "Show Review Threads". The panel switches to a folder view: one group per source file that has a review, in path order, with the same cards as in the file view. The view is read only. A click on a card opens the file and selects the anchor.

## Scope decisions

- The view is built from the `.review` files in the folder and its subfolders. The cards are listed under the source file.
- Files matched by the `files.exclude` and `search.exclude` settings are skipped.
- A `.review` file is not listed when its source is missing or excluded by `criticmarkReview.sidecarExtensions`, as in the file view.
- Hiding resolved threads applies to the folder view too. A file whose threads are all hidden is not listed.
- The view updates when a `.review` file in the folder is written, created or deleted.
- A button in the panel returns to the file view of the active editor. Switching editors does not leave the folder view.
- Add Comment stays in the editor and is not offered in the folder view.
- Out of scope: Reply, Edit, Delete, Resolve, Accept and Reject from the list (CMR-005b).

## What users see

- [ ] **A folder's reviews in one list.** "Show Review Threads" in the Explorer menu of a folder lists the threads of all its `.review` files. Breaks users: no. UAT: yes, by the human: open the list on a folder with several reviews. Why nothing existing does it: the panel shows only the active file.

## Acceptance criteria

- [ ] "Show Review Threads" on a folder shows one group per source file with a review, subfolders included (integration test)
- [ ] Files matched by `files.exclude` or `search.exclude`, and `.review` files whose source is missing or excluded by `criticmarkReview.sidecarExtensions`, are not listed (integration test)
- [ ] A click on a card opens its file and selects the anchor (integration test)
- [ ] Hiding resolved threads hides them in the folder view and drops files with no visible thread (integration test)
- [ ] A reply an agent writes to a `.review` file updates the folder view (integration test)
- [ ] The button returns the panel to the file view of the active editor (integration test)
- [ ] `README.md` describes the folder view (reading)
- [ ] All existing tests continue to pass (`npm test`)

## UAT

- [ ] human: on a folder with several reviews, open the list, click a card, and see an agent's reply appear in the list.

## Questions

1. **Buffer or disk?** When a listed file is open with unsaved changes, is a card placed in the text of the editor or in the text on disk? Proposal: the editor, as the file view does.
