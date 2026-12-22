// @coolroo/walkthrough/react: the provider, the host that draws a tour, the
// launcher, the panel, the offer and the switches; headless hooks; and every
// default piece, each replaceable through the provider's `components`.
export {
  WalkthroughProvider,
  useWalkthrough,
  useWalkthroughContext,
  useWalkthroughState,
  usePath,
  useT,
  type ProviderProps,
  type WalkthroughOptions,
} from "./context.js";
export { TourHost } from "./host.js";
export {
  TutorialOffer,
  TutorialsLauncher,
  TutorialsPanel,
  WalkthroughSwitches,
} from "./panel.js";
export {
  useAnchor,
  usePhone,
  useStep,
  useTour,
  useTutorials,
  type AnchorFound,
} from "./hooks.js";
export {
  Arrow,
  DEFAULT_COMPONENTS,
  DoneCard,
  Launcher,
  OfferCard,
  Panel,
  PanelRow,
  Progress,
  SkipConfirm,
  Spotlight,
  StepCard,
  Switches,
} from "./parts.js";
export { TOKENS, themeStyle, type Theme, type Token } from "./theme.js";
export {
  RICH_TAGS,
  plainText,
  renderRich,
  type RichRenderers,
  type RichTag,
} from "./rich.js";
export type * from "./types.js";
