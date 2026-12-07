# Store Metadata Automation (Fastlane)

On every push to `release`, `.github/workflows/deploy-release.yaml` uses the computed `short_version` (e.g. `2.3.1`):

- **App Store Connect (iOS & macOS, `com.scenarly`)**: `publish-app-store-metadata` creates/updates the new App Store version (`short_version`, leaving review submission manual) and uploads non-empty metadata from `fastlane/metadata/apple/<locale>/`.
- **Google Play (`com.scenarly`)**: `publish-android` uploads the `.aab`, `mapping.txt`, `version_name` (`short_version`), and non-empty metadata from `fastlane/metadata/android/<locale>/` to the `alpha` track.

> **Empty files are safely ignored.** Any `.txt` file left empty will not overwrite or clear the existing value in App Store Connect or Google Play.

## Release Changelogs

Write your English release notes in separate files before pushing to `release`:

- `fastlane/changelog.apple.txt` (max **4,000 characters**) — populates `release_notes.txt` across all 14 Apple locales.
- `fastlane/changelog.android.txt` (max **500 characters**) — populates `changelogs/default.txt` across all 14 Google Play locales.
- Leave either file empty to skip uploading changelogs for that store.
- Per-locale files (`apple/<locale>/release_notes.txt` or `android/<locale>/changelogs/default.txt`), if present and non-empty, take precedence.

## Folder & Locale Mapping

| Language | Apple (`fastlane/metadata/apple/`) | Google Play (`fastlane/metadata/android/`) |
|---|---|---|
| English (US) | `en-US` | `en-US` |
| French | `fr-FR` | `fr-FR` |
| German | `de-DE` | `de-DE` |
| Italian | `it` | `it-IT` |
| Polish | `pl` | `pl-PL` |
| Dutch | `nl-NL` | `nl-NL` |
| Spanish (Spain) | `es-ES` | `es-ES` |
| Portuguese (Brazil) | `pt-BR` | `pt-BR` |
| Turkish | `tr` | `tr-TR` |
| Japanese | `ja` | `ja-JP` |
| Korean | `ko` | `ko-KR` |
| Chinese (Simplified) | `zh-Hans` | `zh-CN` |
| Chinese (Traditional) | `zh-Hant` | `zh-TW` |
| Hindi | `hi` | `hi-IN` |

## Supported Files & Character Limits

### Apple (`fastlane/metadata/apple/<locale>/`)
- `subtitle.txt` — max 30 chars (shared App Info field across iOS & macOS)
- `promotional_text.txt` — max 170 chars
- `description.txt` — max 4000 chars
- Optional: `keywords.txt` (100), `release_notes.txt` (4000), `name.txt` (30)

### Google Play (`fastlane/metadata/android/<locale>/`)
- `title.txt` — max 30 chars
- `short_description.txt` — max 80 chars
- `full_description.txt` — max 4000 chars

## Local Validation

To verify character limits locally after pasting translations:

```bash
bundle install
bundle exec fastlane validate_metadata
```
