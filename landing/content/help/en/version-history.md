---
title: Version history
summary: Go back to an earlier version of your project, from automatic saves or versions you name yourself.
category: Saving, storage & sync
order: 250
---

Version history keeps earlier versions of your whole project so you can go back to one. Open it from **Tools > History** in the top bar.

## Auto-saves

While you write, Scenarly takes a version automatically about a minute after you start making changes, and keeps doing so as you go. To keep the list useful, older auto-saves are thinned out:

| Age | What's kept |
| --- | --- |
| Less than an hour | Every auto-save |
| 1 to 24 hours | One per half hour |
| 1 to 30 days | One per day |
| Older than 30 days | None |

For in-app projects, a project's auto-saves are also capped at 100 MB on the device; past that, the oldest go first.

## Manual saves

Select **Save Current Version** and give it a name, such as "Draft sent to producer". Manual saves are **never removed automatically**. You can rename or delete them.

## Restore a version

Select **Restore** on any version and confirm. The current project is replaced by that version.

- In an **in-app** project, this replaces it on this device.
- In a **cloud** project, this replaces it **for every collaborator**.

Restoring doesn't delete any other version. In an in-app project, Scenarly also saves the current version just before restoring, so a restore can itself be undone from the list.

## Where versions are kept

- **In-app projects**: on this device only. They don't follow the project to other devices.
- **Cloud projects**: in the cloud, shared by everyone on the project. Version history for cloud projects is part of the Cloud plan: a collaborator without Cloud sees an upgrade prompt instead.
