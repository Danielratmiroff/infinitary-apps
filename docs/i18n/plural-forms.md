# Plural forms the compiler states

The message compiler reads the plural forms a language's messages give from the runtime's own `Intl.PluralRules`, whose answer comes with the language data each Node version carries.
Where the Node versions the project runs on disagree, `STATED_PLURAL_FORMS` in `scripts/generate-messages.ts` names the language's forms instead, so one catalog passes the check on every computer.

- Vietnamese gives `other` alone: Node 26's data adds a `one` that Node 24's lacks, and Vietnamese does not inflect nouns for plural.
- When a runtime picks a form the messages do not give, the desktop's compiled messages answer with `other`.
