/** File name of the glossary CSV at the root of the upstream repository. */
export const GLOSSARY_SOURCE_FILENAME = "TechMC Glossary.csv"

export const GLOSSARY_REPOSITORY = `${process.env.GITHUB_GLOSSARY_REPO_OWNER || "TechMC-Glossary"}/${process.env.GITHUB_GLOSSARY_REPO_NAME || "TechMC-Glossary"}`
const path = `main/${encodeURIComponent(GLOSSARY_SOURCE_FILENAME)}`
export const GLOSSARY_GITHUB_URL = `https://github.com/${GLOSSARY_REPOSITORY}`
export const GLOSSARY_EDIT_URL = `${GLOSSARY_GITHUB_URL}/edit/${path}`
export const GLOSSARY_PULLS_URL = `${GLOSSARY_GITHUB_URL}/pulls?q=${encodeURIComponent("is:pr author:@me sort:updated-desc")}`

// The spreadsheet guide always targets upstream, regardless of the overrides above.
const UPSTREAM_REPOSITORY = "TechMC-Glossary/TechMC-Glossary"
export const GLOSSARY_FORK_URL = `https://github.com/${UPSTREAM_REPOSITORY}/fork`
export const GLOSSARY_GITHUB_DEV_URL = `https://github.dev/${UPSTREAM_REPOSITORY}/blob/${path}`
