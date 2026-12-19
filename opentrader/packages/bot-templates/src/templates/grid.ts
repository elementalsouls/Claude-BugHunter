import { z } from "zod";
import type { IBotConfiguration, TBotContext } from "@opentrader/bot-processor";
import { calcGridLines } from "@opentrader/tools";
import type { GridBotConfig } from "./grid-bot.js";
import { gridBot } from "./grid-bot.js";

/**
 * Wrapper for the `gridBot` template with a simplified configuration.
 * @param ctx - Bot context
 */
export function* grid(ctx: TBotContext<GridBotLiteConfig>) {
  const { config } = ctx;

  const gridLines = calcGridLines(
    config.settings.highPrice,
    config.settings.lowPrice,
    config.settings.gridLevels,
    config.settings.quantityPerGrid,
  );

  // Create a new context for the `gridBot` template
  const gridBotCtx: TBotContext<GridBotConfig> = {
    ...ctx,
    config: {
      ...ctx.config,
      settings: {
        gridLines,
      },
    },
  };

  yield* gridBot(gridBotCtx);
}

grid.displayName = "Grid Bot";
grid.description =
  "La stratégie de grille est une approche neutre vis-à-vis du marché : elle place une série d'ordres d'achat et de vente à intervalles réguliers au-dessus et en dessous du prix actuel. Elle tire parti de la volatilité pour profiter des fluctuations de prix, sans chercher à prédire la direction du marché.";
grid.hidden = true;
grid.schema = z.object({
  highPrice: z.number().positive().describe("Prix le plus haut de la grille"),
  lowPrice: z.number().positive().describe("Prix le plus bas de la grille"),
  gridLevels: z.number().positive().describe("Nombre de niveaux de la grille"),
  quantityPerGrid: z.number().positive().describe("Quantité de devise de base par niveau"),
});
grid.runPolicy = {
  onTradeCompleted: true,
};

export type GridBotLiteConfig = IBotConfiguration<z.infer<typeof grid.schema>>;
