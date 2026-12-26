"use client"

import { isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"

import {
  GroupFault,
  LABEL_CLASS,
  NumberField,
  PanelInvalid,
  SwitchField,
} from "@/components/microtiming/editor/fields"
import { attempt, type PanelProps } from "@/components/microtiming/editor/panel"
import {
  invalidAt,
  NUMBERS,
  settingAt,
  SWITCHES,
  writeSetting,
} from "@/lib/microtiming/editor-config"

const RANDOM_TICK_SPEED = "/gamerules/randomTickSpeed"

export function RulesPanel({ config, edit, invalid }: PanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor.rules")
  const isBroken = (key: "rules" | "gamerules") =>
    config[key] !== undefined && !isRecord(config[key])
  const broken = { rules: isBroken("rules"), gamerules: isBroken("gamerules") }

  const switches = (group: "rules" | "gamerules") =>
    SWITCHES.flatMap((pointer) => {
      const [, parent, name] = pointer.split("/")
      return parent === group ? (
        <SwitchField
          key={pointer}
          label={<code className="mono-label">{name}</code>}
          hint={t(`hints.${name}`)}
          value={settingAt(config, pointer) ?? false}
          disabled={broken[group]}
          invalid={invalidAt(invalid, pointer)}
          onChange={(on) => attempt(edit, (draft) => writeSetting(draft, pointer, on))}
        />
      ) : (
        []
      )
    })
  const heading = (group: "rules" | "gamerules" | "simulator") => (
    <h3 className={LABEL_CLASS}>{t(`groups.${group}`)}</h3>
  )

  return (
    <section aria-label={t("title")} className="space-y-8">
      <PanelInvalid
        invalid={invalid}
        places={[
          ...SWITCHES,
          RANDOM_TICK_SPEED,
          "/lightLevel",
          "/frameWorkLimit",
          ...(broken.rules ? ["/rules"] : []),
          ...(broken.gamerules ? ["/gamerules"] : []),
        ]}
      />
      <div className="space-y-3">
        {heading("rules")}
        {broken.rules ? <GroupFault path="/rules" value={config.rules} expected="group" /> : null}
        {switches("rules")}
      </div>
      <div className="space-y-3">
        {heading("gamerules")}
        {broken.gamerules ? (
          <GroupFault path="/gamerules" value={config.gamerules} expected="group" />
        ) : null}
        {switches("gamerules")}
        <NumberField
          label={<code className="mono-label">randomTickSpeed</code>}
          hint={t("hints.randomTickSpeed")}
          limits={NUMBERS[RANDOM_TICK_SPEED]}
          value={settingAt(config, RANDOM_TICK_SPEED)}
          disabled={broken.gamerules}
          invalid={invalidAt(invalid, RANDOM_TICK_SPEED)}
          onCommit={(value) =>
            attempt(edit, (draft) => writeSetting(draft, RANDOM_TICK_SPEED, value))
          }
        />
      </div>
      <div className="space-y-5">
        {heading("simulator")}
        {(["lightLevel", "frameWorkLimit"] as const).map((name) => (
          <NumberField
            key={name}
            label={t(`names.${name}`)}
            hint={t(`hints.${name}`)}
            limits={NUMBERS[`/${name}`]}
            value={config[name]}
            invalid={invalidAt(invalid, `/${name}`)}
            onCommit={(value) => attempt(edit, (draft) => writeSetting(draft, `/${name}`, value))}
          />
        ))}
      </div>
    </section>
  )
}
