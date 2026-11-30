---
title: Scene and page locking
summary: How locked scene and page numbers work, how new ones are lettered, and how to omit a scene.
category: Production
order: 630
---

Both switches are in **Tools > Production** in the top bar. [Lock a draft](/help/lock-a-draft) turns them on together.

## Scene locking

When scene locking is on, every scene keeps the number it had when you locked. Add a scene and it gets a **letter** instead of renumbering the rest:

- A new scene between 12 and 13 becomes **12A**, then **12B** for the next one.
- A scene inserted between 12A and 12B becomes **12AA**.

Scenes that don't have a permanent number yet are listed under **Non-locked scenes** in the Production panel.

### Relock

Select **Relock** next to Scene locking to give those scenes permanent numbers. Scenes that are already locked keep theirs.

### Suffix or prefix

In **Settings > Production > Scene numbering**, choose how new scenes between two locked scenes are lettered:

- **Suffix**: the letter goes after, as in 12A, 12B (the usual convention).
- **Prefix**: the letter goes before the next number, as in A13.

Changing this only affects scenes numbered from then on. Locked numbers never change.

### Skipped letters

Some letters are easily mistaken for numbers. In **Settings > Production > Skipped letters**, choose which to leave out of scene numbers: **I**, **O**, **Q** and **Z** can be skipped. I and O are skipped by default, so the scene after 12H is 12J.

### Unlock scenes

Turn **Scene locking** off and confirm. Every scene goes back to being numbered in order. This affects everyone on the project.

## Omit a scene

In production, a cut scene keeps its number so the rest don't shift. Right-click the scene heading, in the script or in the **Scenes** list, and choose **Omit scene**.

- The heading is replaced by **OMITTED**, still carrying the scene's number.
- The scene's content is set aside, not deleted, and leaves the page.

To bring it back, right-click the OMITTED heading and choose **Unomit scene**. The original heading and content return.

Omitting a scene is undone by **⌘Z** / **Ctrl+Z** like any other edit.

## Page locking

When page locking is on, the page breaks stay where they were when you locked, and so do the page numbers. If you add material to page 37 and it no longer fits, the overflow goes onto a new page **37A** instead of pushing every following page along. Shorten a page and the gap stays at the bottom.

Pages that don't have a permanent number yet are listed under **Non-locked pages**. Select **Relock** next to Page locking to give them one. Locked pages are marked in **Pages View** (see [Views and focus](/help/views-and-focus)).

Turn **Page locking** off and confirm to go back to natural page breaks and numbers.
