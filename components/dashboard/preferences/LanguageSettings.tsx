"use client";

import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { BookOpen, Check, Download, Globe, Loader2, Mic, Plus, SpellCheck, X } from "lucide-react";
import sharedStyles from "../project/ProjectSettings.module.css";
import styles from "./SpellcheckSettings.module.css";
import Section, { SettingsSectionGroup as SectionGroup } from "@components/dashboard/SettingsSection";
import { UserLanguage } from "@src/lib/utils/types";
import { useLocale } from "@src/context/LocaleContext";
import { useCjkFont } from "@src/context/CjkFontContext";
import { CJK_FONT_DOWNLOAD_SIZE_BYTES, formatFontSize } from "@src/lib/fonts/cjk-fonts";
import { useSettings } from "@src/lib/utils/hooks";
import { useSpellcheck } from "@src/context/SpellcheckContext";
import { READ_ALOUD_ENABLED, useReadAloud } from "@src/context/ReadAloudContext";
import { ProjectContext } from "@src/context/ProjectContext";
import {
    BUILTIN_DICTIONARY_CODE,
    DICTIONARY_CATALOG,
    formatDictionarySize,
} from "@src/lib/spellcheck/spellcheck-dictionaries";
import { VOICE_CATALOG, formatVoiceSize } from "@src/lib/tts/voice-catalog";
import { MODEL_VARIANTS, ModelQuality } from "@src/lib/tts/runtime";
import { getDictationLanguage, isDictationSupported, setDictationLanguage } from "@src/lib/editor/use-dictation";
import Dropdown, { DropdownOption } from "@components/utils/Dropdown";
import { useTranslations } from "next-intl";

const LANGUAGE_OPTIONS: DropdownOption[] = [
    { value: "en", label: "English" },
    { value: "es", label: "Español" },
    { value: "fr", label: "Français" },
    { value: "de", label: "Deutsch" },
    { value: "it", label: "Italiano" },
    { value: "nl", label: "Nederlands" },
    { value: "pt", label: "Português" },
    { value: "pl", label: "Polski" },
    { value: "tr", label: "Türkçe" },
    { value: "zh", label: "简体中文" },
    { value: "zh-TW", label: "繁體中文" },
    { value: "ko", label: "한국어" },
    { value: "ja", label: "日本語" },
    { value: "hi", label: "हिन्दी" },
];

const LanguageSettings = () => {
    const { locale, setLanguage } = useLocale();
    const { saveSettings } = useSettings();
    const t = useTranslations("language");
    const { spellcheckLang, setSpellcheckLang, installedDictionaries, downloadProgress, installDictionary } =
        useSpellcheck();
    const {
        isInstalled: cjkInstalled,
        installedSize: cjkInstalledSize,
        isDownloading: cjkDownloading,
        downloadProgress: cjkProgress,
        downloadError: cjkError,
        installCjkFont,
        uninstallCjkFont,
    } = useCjkFont();
    const {
        installedModels,
        activeModel,
        downloadingModel,
        downloadProgress: voiceProgress,
        gpuAvailable,
        installModel,
        removeModel,
        setActiveModel,
    } = useReadAloud();
    const { repository } = useContext(ProjectContext);

    const [wordInput, setWordInput] = useState("");
    const [customWords, setCustomWords] = useState<string[]>([]);

    // Dictation (footer mic) language — a device preference read/written directly
    // to localStorage. Only meaningful where the browser has speech recognition.
    const dictationSupported = useMemo(() => isDictationSupported(), []);
    const [dictationLang, setDictationLangState] = useState(() => getDictationLanguage());
    const handleDictationChange = useCallback((value: string) => {
        setDictationLangState(value);
        setDictationLanguage(value);
    }, []);

    // Same shape as the spell-check options: a globe icon marks the trigger.
    const displayLanguageOptions: DropdownOption[] = useMemo(
        () =>
            LANGUAGE_OPTIONS.map((opt) => ({
                ...opt,
                triggerLabel: (
                    <span className={styles.triggerLabel}>
                        <Globe size={14} className={styles.triggerIcon} />
                        {opt.label}
                    </span>
                ),
            })),
        [],
    );

    // Same shape as the spell-check options: a mic icon marks the trigger.
    const dictationOptions: DropdownOption[] = useMemo(
        () =>
            LANGUAGE_OPTIONS.map((opt) => ({
                ...opt,
                triggerLabel: (
                    <span className={styles.triggerLabel}>
                        <Mic size={14} className={styles.triggerIcon} />
                        {opt.label}
                    </span>
                ),
            })),
        [],
    );

    const dictMap = useMemo(() => repository?.getState()?.dictionary() ?? null, [repository]);

    // Sync word list from Yjs map and observe live changes
    useEffect(() => {
        if (!dictMap) return;

        const sync = () => {
            const words: string[] = [];
            dictMap.forEach((_, word) => words.push(word));
            setCustomWords(words.sort());
        };

        sync();
        dictMap.observe(sync);
        return () => {
            dictMap.unobserve(sync);
            setCustomWords([]);
        };
    }, [dictMap]);

    const handleAddWord = useCallback(() => {
        const trimmed = wordInput.trim();
        if (!trimmed || !dictMap) return;
        dictMap.set(trimmed, true);
        setWordInput("");
    }, [wordInput, dictMap]);

    const handleRemoveWord = useCallback(
        (word: string) => {
            dictMap?.delete(word);
        },
        [dictMap],
    );

    const spellcheckOptions: DropdownOption[] = useMemo(() => {
        return DICTIONARY_CATALOG.map((dict) => {
            const isBuiltin = dict.code === BUILTIN_DICTIONARY_CODE;
            const installed = installedDictionaries.find((d) => d.code === dict.code);
            const isDownloading = downloadProgress?.code === dict.code;

            return {
                value: dict.code,
                label: (
                    <div className={styles.dictOption}>
                        <span>{dict.name}</span>
                        <span className={styles.dictMeta}>
                            {isBuiltin ? (
                                <>
                                    <span className={styles.size}>{t("spellcheckBuiltin")}</span>
                                    <Check size={14} className={styles.checkmark} />
                                </>
                            ) : isDownloading ? (
                                <Loader2 size={14} className={styles.spinner} />
                            ) : installed ? (
                                <>
                                    <span className={styles.size}>{formatDictionarySize(installed.size)}</span>
                                    <Check size={14} className={styles.checkmark} />
                                </>
                            ) : (
                                <Download size={14} className={styles.download} />
                            )}
                        </span>
                    </div>
                ),
                triggerLabel: (
                    <span className={styles.triggerLabel}>
                        <SpellCheck size={14} className={styles.triggerIcon} />
                        {dict.name}
                    </span>
                ),
            };
        });
    }, [installedDictionaries, downloadProgress, t]);

    const handleSpellcheckChange = useCallback(
        (value: string) => {
            const isInstalled = value === BUILTIN_DICTIONARY_CODE || installedDictionaries.some((d) => d.code === value);
            if (isInstalled) {
                setSpellcheckLang(value);
            } else {
                installDictionary(value);
            }
        },
        [installedDictionaries, setSpellcheckLang, installDictionary],
    );

    const modelDownloadPct =
        voiceProgress && voiceProgress.total > 0
            ? Math.round((voiceProgress.loaded / voiceProgress.total) * 100)
            : null;
    const cjkDownloadPct =
        cjkProgress && cjkProgress.total > 0
            ? Math.min(100, Math.round((cjkProgress.loaded / cjkProgress.total) * 100))
            : null;

    // Read Aloud runs on the GPU, so without one the model is unavailable.
    const gpuMissing = gpuAvailable === false;
    const modelNameKey: Record<ModelQuality, string> = {
        high: "ttsModelHigh",
    };

    const hasProjectDict = Boolean(spellcheckLang && dictMap);

    return (
        <SectionGroup className={sharedStyles.settingsForm}>
            <Section title={t("label")}>
                <p className={sharedStyles.helpText}>{t("helpText")}</p>
                <Dropdown
                    value={locale}
                    onChange={(value) => { setLanguage(value as UserLanguage); saveSettings({ language: value as UserLanguage }); }}
                    options={displayLanguageOptions}
                    className={sharedStyles.input}
                />
            </Section>

            <Section title={t("spellcheckLabel")}>
                <p className={sharedStyles.helpText}>{t("spellcheckHelpText")}</p>
                <div className={hasProjectDict ? styles.spellcheckGroup : undefined}>
                    <Dropdown
                        value={spellcheckLang ?? "en"}
                        onChange={handleSpellcheckChange}
                        options={spellcheckOptions}
                        className={
                            hasProjectDict ? `${sharedStyles.input} ${styles.spellcheckDropdown}` : sharedStyles.input
                        }
                    />

                    {hasProjectDict && (
                        <div className={styles.dictSection}>
                            <div className={styles.dictCardHeader}>
                                <BookOpen size={14} className={styles.triggerIcon} />
                                <span className={styles.dictCardTitle}>{t("customDictLabel")}</span>
                                {customWords.length > 0 && (
                                    <span className={styles.dictCardBadge}>{customWords.length}</span>
                                )}
                            </div>

                            <div className={styles.wordInputRow}>
                                <input
                                    value={wordInput}
                                    onChange={(e) => setWordInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") handleAddWord();
                                    }}
                                />
                                <button
                                    className={styles.addBtn}
                                    onClick={handleAddWord}
                                    disabled={!wordInput.trim()}
                                >
                                    <Plus size={14} />
                                    {t("customDictAdd")}
                                </button>
                            </div>
                            {customWords.length > 0 && (
                                <div className={styles.wordList}>
                                    {customWords.map((word) => (
                                        <div key={word} className={styles.wordItem}>
                                            <span className={styles.wordText}>{word}</span>
                                            <button
                                                type="button"
                                                className={styles.removeWordBtn}
                                                onClick={() => handleRemoveWord(word)}
                                            >
                                                <X size={12} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <p className={sharedStyles.helpText}>{t("customDictHelpText")}</p>
                        </div>
                    )}
                </div>
            </Section>

            {dictationSupported && (
                <Section title={t("dictationLabel")}>
                    <p className={sharedStyles.helpText}>{t("dictationHelpText")}</p>
                    <Dropdown
                        value={dictationLang}
                        onChange={handleDictationChange}
                        options={dictationOptions}
                        className={sharedStyles.input}
                    />
                </Section>
            )}

            {READ_ALOUD_ENABLED && (
                <Section title={t("ttsLabel")}>
                    <p className={sharedStyles.helpText}>{t("ttsHelpText", { count: VOICE_CATALOG.length })}</p>
                    <div className={styles.voiceList}>
                        {MODEL_VARIANTS.map((m) => {
                            const installed = installedModels[m.quality];
                            const isActive = activeModel === m.quality;
                            const isDownloading = downloadingModel === m.quality;
                            const onRowClick = () => {
                                if (isDownloading || gpuMissing) return;
                                if (!installed) installModel(m.quality);
                                else if (!isActive) setActiveModel(m.quality);
                            };
                            return (
                                <div
                                    key={m.quality}
                                    className={`${styles.voiceRow} ${isActive ? styles.voiceInstalled : ""} ${gpuMissing ? styles.voiceDisabled : ""}`}
                                    onClick={onRowClick}
                                >
                                    <span className={styles.voiceNameWrap}>
                                        <span className={styles.voiceName}>{t(modelNameKey[m.quality])}</span>
                                    </span>
                                    <span className={styles.dictMeta}>
                                        {isDownloading ? (
                                            <>
                                                {modelDownloadPct !== null && (
                                                    <span className={styles.percent}>{modelDownloadPct}%</span>
                                                )}
                                                <Loader2 size={14} className={styles.spinner} />
                                            </>
                                        ) : gpuMissing ? (
                                            <span className={styles.size}>{formatVoiceSize(m.size)}</span>
                                        ) : installed ? (
                                            <>
                                                {isActive ? (
                                                    <span className={styles.activeTag}>{t("ttsActive")}</span>
                                                ) : (
                                                    <span className={styles.activateTag}>{t("ttsActivate")}</span>
                                                )}
                                                <span className={styles.size}>{formatVoiceSize(m.size)}</span>
                                                <button
                                                    className={styles.voiceRemove}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        removeModel(m.quality);
                                                    }}
                                                    aria-label={t("ttsRemove")}
                                                    title={t("ttsRemove")}
                                                >
                                                    <X size={13} />
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <span className={styles.size}>{formatVoiceSize(m.size)}</span>
                                                <Download size={14} className={styles.download} />
                                            </>
                                        )}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                    {gpuMissing && <p className={sharedStyles.helpText}>{t("ttsNoGpuHelp")}</p>}
                </Section>
            )}

            <Section title={t("fontsLabel")}>
                <p className={sharedStyles.helpText}>{t("fontsHelpText")}</p>
                <div className={styles.voiceList}>
                    {[
                        { name: "Courier Prime", scripts: t("fontScriptsLatin") },
                        { name: "FreeMono", scripts: t("fontScriptsArabic") },
                        { name: "Cousine", scripts: t("fontScriptsGreekHebrew") },
                    ].map((font) => (
                        <div key={font.name} className={`${styles.voiceRow} ${styles.voiceInstalled}`}>
                            <span className={styles.fontInfo}>
                                <span className={styles.voiceName}>{font.name}</span>
                                <span className={styles.fontScripts}>{font.scripts}</span>
                            </span>
                            <span className={styles.dictMeta}>
                                <span className={styles.size}>{t("spellcheckBuiltin")}</span>
                                <Check size={14} className={styles.checkmark} />
                            </span>
                        </div>
                    ))}

                    <div
                        className={`${styles.voiceRow} ${cjkInstalled ? styles.voiceInstalled : ""}`}
                        onClick={() => {
                            if (!cjkInstalled && !cjkDownloading) void installCjkFont();
                        }}
                    >
                        <span className={styles.fontInfo}>
                            <span className={styles.voiceName}>Sarasa Mono SC</span>
                            <span className={styles.fontScripts}>{t("fontScriptsCjk")}</span>
                        </span>
                        <span className={styles.dictMeta}>
                            {cjkDownloading ? (
                                <>
                                    {cjkDownloadPct !== null && (
                                        <span className={styles.percent}>{cjkDownloadPct}%</span>
                                    )}
                                    <Loader2 size={14} className={styles.spinner} />
                                </>
                            ) : cjkInstalled ? (
                                <>
                                    <span className={styles.size}>
                                        {formatFontSize(cjkInstalledSize || CJK_FONT_DOWNLOAD_SIZE_BYTES)}
                                    </span>
                                    <Check size={14} className={styles.checkmark} />
                                    <button
                                        className={styles.voiceRemove}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void uninstallCjkFont();
                                        }}
                                        aria-label={t("cjkFontRemove")}
                                        title={t("cjkFontRemove")}
                                    >
                                        <X size={13} />
                                    </button>
                                </>
                            ) : (
                                <>
                                    <span className={styles.size}>{formatFontSize(CJK_FONT_DOWNLOAD_SIZE_BYTES)}</span>
                                    <Download size={14} className={styles.download} />
                                </>
                            )}
                        </span>
                    </div>
                </div>
                {cjkError && <p className={sharedStyles.helpText}>{t("cjkFontError")}</p>}
            </Section>
        </SectionGroup>
    );
};

export default LanguageSettings;
