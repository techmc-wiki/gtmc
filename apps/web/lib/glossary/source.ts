/** File name of the glossary CSV at the root of the upstream repository. */
export const GLOSSARY_SOURCE_FILENAME = "TechMC Glossary.csv"

export const GLOSSARY_REPOSITORY = `${process.env.GITHUB_GLOSSARY_REPO_OWNER || "TechMC-Glossary"}/${process.env.GITHUB_GLOSSARY_REPO_NAME || "TechMC-Glossary"}`
const path = `main/${encodeURIComponent(GLOSSARY_SOURCE_FILENAME)}`
export const GLOSSARY_GITHUB_URL = `https://github.com/${GLOSSARY_REPOSITORY}`
export const GLOSSARY_EDIT_URL = `${GLOSSARY_GITHUB_URL}/edit/${path}`
export const GLOSSARY_CSV_URL = `https://raw.githubusercontent.com/${GLOSSARY_REPOSITORY}/${path}`
