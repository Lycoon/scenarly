import type { HelpLocale } from "./help";

export type HelpUiStrings = {
    pageTitle: string;
    pageTitleTemplate: (articleTitle: string) => string;
    pageDescription: string;
    introBeforeContact: string;
    contactLinkText: string;
    introAfterContact: string;
    allTopics: string;
    onThisPage: string;
    browseHelp: string;
    languageLabel: string;
    searchPlaceholderHero: string;
    searchPlaceholderCompact: string;
    searchAriaLabel: string;
    searchClear: string;
    searchResultsAriaLabel: string;
    searchFailed: string;
    searching: string;
    searchEmptyBeforeQuery: string;
    searchEmptyAfterQuery: string;
    contactSupport: string;
    showingResultsFor: string;
};

export const HELP_UI: Record<HelpLocale, HelpUiStrings> = {
    en: {
        pageTitle: "Help",
        pageTitleTemplate: (t) => `${t} | Scenarly® Help`,
        pageDescription: "Guides and answers for writing with Scenarly.",
        introBeforeContact:
            "Guides and answers for writing with Scenarly. Can't find what you need? Open Settings > Help in the app to send us a request, or use the ",
        contactLinkText: "contact form",
        introAfterContact: ".",
        allTopics: "All topics",
        onThisPage: "On this page",
        browseHelp: "Browse help",
        languageLabel: "Help language",
        searchPlaceholderHero: "Search help articles…",
        searchPlaceholderCompact: "Search help",
        searchAriaLabel: "Search help articles",
        searchClear: "Clear search",
        searchResultsAriaLabel: "Search results",
        searchFailed: "Search couldn't load. Check your connection and try again.",
        searching: "Searching…",
        searchEmptyBeforeQuery: "No articles match “",
        searchEmptyAfterQuery: "”. Try other words, or ",
        contactSupport: "contact support",
        showingResultsFor: "Showing results for",
    },
    fr: {
        pageTitle: "Aide",
        pageTitleTemplate: (t) => `${t} | Aide Scenarly®`,
        pageDescription: "Guides et réponses pour écrire avec Scenarly.",
        introBeforeContact:
            "Guides et réponses pour écrire avec Scenarly. Vous ne trouvez pas ce qu'il vous faut ? Ouvrez Paramètres > Aide dans l'application pour nous envoyer une demande, ou utilisez le ",
        contactLinkText: "formulaire de contact",
        introAfterContact: ".",
        allTopics: "Tous les sujets",
        onThisPage: "Sur cette page",
        browseHelp: "Parcourir l'aide",
        languageLabel: "Langue de l'aide",
        searchPlaceholderHero: "Rechercher dans l'aide…",
        searchPlaceholderCompact: "Rechercher",
        searchAriaLabel: "Rechercher des articles d'aide",
        searchClear: "Effacer la recherche",
        searchResultsAriaLabel: "Résultats de recherche",
        searchFailed: "La recherche n'a pas pu charger. Vérifiez votre connexion et réessayez.",
        searching: "Recherche…",
        searchEmptyBeforeQuery: "Aucun article ne correspond à « ",
        searchEmptyAfterQuery: " ». Essayez d'autres mots, ou ",
        contactSupport: "contactez le support",
        showingResultsFor: "Résultats pour",
    },
    es: {
        pageTitle: "Ayuda",
        pageTitleTemplate: (t) => `${t} | Ayuda de Scenarly®`,
        pageDescription: "Guías y respuestas para escribir con Scenarly.",
        introBeforeContact:
            "Guías y respuestas para escribir con Scenarly. ¿No encuentras lo que necesitas? Abre Ajustes > Ayuda en la aplicación para enviarnos una solicitud, o usa el ",
        contactLinkText: "formulario de contacto",
        introAfterContact: ".",
        allTopics: "Todos los temas",
        onThisPage: "En esta página",
        browseHelp: "Explorar la ayuda",
        languageLabel: "Idioma de la ayuda",
        searchPlaceholderHero: "Buscar artículos de ayuda…",
        searchPlaceholderCompact: "Buscar",
        searchAriaLabel: "Buscar artículos de ayuda",
        searchClear: "Borrar búsqueda",
        searchResultsAriaLabel: "Resultados de búsqueda",
        searchFailed: "No se pudo cargar la búsqueda. Revisa tu conexión e inténtalo de nuevo.",
        searching: "Buscando…",
        searchEmptyBeforeQuery: "Ningún artículo coincide con «",
        searchEmptyAfterQuery: "». Prueba con otras palabras, o ",
        contactSupport: "contacta con soporte",
        showingResultsFor: "Mostrando resultados para",
    },
};
