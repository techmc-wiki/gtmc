import type { BotState, BotUse } from "./types"

export function useTick(bot: BotState, use: BotUse, attempt: () => boolean): void {
  if (bot.done) return
  const interval = use.kind === "interval" ? use.ticks : 1
  if (--bot.next > 0) {
    bot.cooldown = 0
    return
  }
  if (interval === 1 && use.kind !== "continuous") bot.cooldown = 0
  if (bot.cooldown > 0) bot.cooldown--
  else if (attempt()) bot.cooldown = 3
  if (use.kind === "once") bot.done = true
  bot.next = interval
}
