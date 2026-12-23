<img src="https://www.techmc.wiki/apple-touch-icon.png" alt="GTMC" width="64" />

# GTMC Authoring Tools

Write [Graduate Texts in Minecraft](https://www.techmc.wiki) articles and edit their interactive schematics in VS Code. The interface follows the VS Code display language, in English or Simplified Chinese. The extension runs in the browser extension host on desktop VS Code and [github.dev](https://github.dev/techmc-wiki/Articles).

## Preview an article

Open a Markdown article and run **GTMC: Open Article Preview to the Side** from the Command Palette. The preview updates as you type. Open the article folder as a workspace so the preview can resolve local images and schematics.

Use **Trigger Suggest** for completions and snippets. Check the **Problems** panel for issues with article metadata, directives, Java source references and schematic configuration.

## Edit a schematic

1. Open a `.litematic` file in Explorer or run **GTMC: Open Schematic**. If it has an interaction, the interaction editor opens with the schematic. Otherwise choose **Create interaction** beside the schematic.
2. To declare an interactive block such as a lever or a door, select it in the schematic and choose **Add action**. The form opens with the block and a free ID filled in. Choose **Apply** to save it.
3. To edit the presentation timeline, choose **Create presentation** at the top of the interaction panel. If it already exists, the button reads **Open presentation**. In the presentation editor, **Open interaction** takes you back.
4. Keep the files together with the same base name. For example, `clock.litematic`, `clock.interaction.json` and `clock.presentation.json` belong in the same folder.

The viewer does not modify the schematic. Save the JSON files in VS Code. To edit their source directly, use **Reopen Editor With… → Text Editor**. The JSON schemas also provide validation and suggestions there.

## Block textures

Schematics are drawn with Minecraft's block textures. The extension downloads them from [www.techmc.wiki](https://www.techmc.wiki) when you open a schematic, and keeps a copy for offline use. Turn off `gtmc.vanillaTextures` to draw blocks in flat colors without a download.

Turn on `gtmc.redstoneDisplay` to show signal strength, note pitch, direction and other redstone states on the blocks. It draws the [XK Redstone Display](https://modrinth.com/resourcepack/xk-redstone-display) resource pack by XeKr over Minecraft's textures. The pack is licensed under [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/) and downloaded unmodified from [www.techmc.wiki](https://www.techmc.wiki). It is not part of the extension.

To draw other textures over them, list resource packs in `gtmc.resourcePacks`, lowest priority first:

```json
"gtmc.resourcePacks": ["packs/base.zip", "https://example.com/overlay.zip"]
```

Each entry is an `https` address or a path in the workspace folder, up to 64 MiB. A server has to allow requests from other sites (CORS). Only the `assets` folder at the root of a pack is used. Version-specific `overlays` declared in `pack.mcmeta` are ignored. In a workspace that you have not trusted, packs from its settings are ignored.

Textures need WebGPU. Without it, or when the textures cannot be loaded, blocks are drawn in flat colors and everything else works the same. A gray cube stands for a block that has no model of its own, such as one that a piston is moving, or that the textures do not include.

## Build a local VSIX

From the [GTMC repository](https://github.com/techmc-wiki/gtmc) root, run:

```sh
pnpm install --frozen-lockfile --filter . --filter 'authoring...'
pnpm --filter authoring run package
```

In desktop VS Code, run **Extensions: Install from VSIX…** and select `apps/vscode/authoring.vsix`. Packaging builds the extension locally and does not publish it.
