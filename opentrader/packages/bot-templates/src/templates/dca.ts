import { evaluateConditions, extractIndicators, IndicatorsValues, requiredHistory } from "@opentrader/tools";
import { z } from "zod";
import { logger } from "@opentrader/logger";
import { BarSize, ZDcaBotSettings } from "@opentrader/types";
import {
  useDca,
  cancelSmartTrade,
  IBotConfiguration,
  TBotContext,
  BotTemplate,
  useIndicators,
  type SmartTradeService,
} from "@opentrader/bot-processor";

export function* dca(ctx: TBotContext<DCABotConfig>) {
  const { config, onStart, onStop } = ctx;
  const { settings } = config;

  if (onStop) {
    yield cancelSmartTrade();
    logger.info(`[DCA] Bot with ${config.symbol} pair stopped`);

    return;
  }

  if (onStart) {
    logger.info(`[DCA] Bot strategy started on ${config.symbol} pair`);

    return;
  }

  const indicators: IndicatorsValues = yield useIndicators(extractIndicators(settings.entry.conditions));
  const shouldEntry = evaluateConditions(settings.entry.conditions, indicators);

  if (shouldEntry) {
    const options = {
      price: settings.entry.price,
      quantity: settings.entry.quantity,
      tpPercent: settings.tp.percent / 100,
      slPercent: settings.sl ? settings.sl.percent / 100 : undefined,
      safetyOrders: settings.safetyOrders.map((so) => ({
        relativePrice: -so.priceDeviation / 100,
        quantity: so.quantity,
      })),
    };

    const trade: SmartTradeService = yield useDca(options);
    if (trade.isCompleted()) {
      yield trade.replace();
      logger.info(`[DCA] Trade replaced`);
    }

    logger.info(options, `[DCA] Entry executed`);
  }

  logger.info(`[DCA] Strategy executed`);
}

dca.displayName = "DCA Bot";
dca.description =
  "Le DCA (Dollar-Cost Averaging, achat moyenné) est une stratégie qui ouvre une position en plusieurs petits ordres, appelés ordres de sécurité. Ils sont placés à des niveaux prédéfinis sous le prix d'entrée initial. Cette méthode réduit l'impact des mouvements de prix défavorables en abaissant le coût moyen de la position. Quand le marché se retourne et que le prix atteint un niveau favorable, la position est clôturée au niveau de prise de profit. Cette stratégie est surtout efficace sur les marchés volatils : elle permet de profiter des fluctuations tout en limitant le risque de mal choisir le moment d'une seule grosse entrée.";
dca.hidden = true;
dca.schema = ZDcaBotSettings;

dca.runPolicy = {
  onOrderFilled: true,
  onCandleClosed: true,
} satisfies Template["runPolicy"];

dca.requiredHistory = (({ settings }) => {
  const indicatorsOptions = extractIndicators(settings.entry.conditions);
  return requiredHistory(indicatorsOptions);
}) satisfies Template["requiredHistory"];

dca.timeframe = BarSize.ONE_MINUTE;

dca.watchers = {
  watchCandles: ({ symbol }: IBotConfiguration) => symbol,
};

type Template = BotTemplate<DCABotConfig>;

export type DCABotConfig = IBotConfiguration<z.infer<typeof dca.schema>>;
