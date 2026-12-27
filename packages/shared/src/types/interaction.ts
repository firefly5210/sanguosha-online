import type { CardInstance, CardName, DamageElement, Suit } from './card.js';
import type { GeneralId } from './general.js';
import type { DraftMode } from './room.js';

export interface InteractionRequestBase {
  requestId: string;
  playerId: string;
  timeoutMs: number;
  promptText: string;
  cancellable: boolean;
}

export interface InteractionResponseBase {
  requestId: string;
  cancelled?: boolean;
}

// ---------------------------------------------------------------------------
// 1. play_phase (出牌阶段空闲询问)
// ---------------------------------------------------------------------------

export interface PlayableCardOption {
  cardId: string;
  needsTarget: boolean;
  minTargets: number;
  maxTargets: number;
  validTargetIds: string[];
  /** True for cards that support recast in play phase (e.g. 铁索连环). */
  canRecast?: boolean;
}

export interface UsableSkillOption {
  skillId: string;
  labelZh: string;
  mode: 'active' | 'viewAs';
  minCards: number;
  maxCards: number;
  validCardIds: string[];
  allowEquipCards?: boolean;
  sameSuitRequired?: boolean;
  minTargets: number;
  maxTargets: number;
  validTargetIds: string[];
  viewAsCardName?: CardName;
  viewAsElement?: DamageElement;
  hintZh?: string;
}

export interface PlayPhaseRequest extends InteractionRequestBase {
  kind: 'play_phase';
  playableCards: PlayableCardOption[];
  usableSkills: UsableSkillOption[];
}

export interface PlayPhaseResponse extends InteractionResponseBase {
  kind: 'play_phase';
  action: 'use_card' | 'recast_card' | 'use_skill' | 'end_phase';
  cardId?: string;
  skillId?: string;
  selectedCardIds?: string[];
  targetIds?: string[];
  viewAsCardName?: CardName;
}

// ---------------------------------------------------------------------------
// 2. use_or_play_card (响应使用或打出牌：闪/杀/求桃/无懈/鬼才/火攻/铁骑)
// ---------------------------------------------------------------------------

export type UseOrPlayCardReason =
  | 'shan'
  | 'sha'
  | 'peach_save'
  | 'nullification'
  | 'guicai'
  | 'huogong_discard'
  | 'tieqi_discard'
  | 'custom';

export interface UseOrPlayCardContext {
  sourcePlayerId?: string;
  targetPlayerId?: string;
  cardName?: CardName;
  damageAmount?: number;
  judgeCard?: CardInstance;
  needCount?: number;
}

export interface UseOrPlayCardRequest extends InteractionRequestBase {
  kind: 'use_or_play_card';
  usage: 'use' | 'play';
  reason: UseOrPlayCardReason;
  requiredCardNames?: CardName[];
  requiredSuits?: Suit[];
  validCardIds: string[];
  usableViewAsSkills: UsableSkillOption[];
  context?: UseOrPlayCardContext;
}

export interface UseOrPlayCardResponse extends InteractionResponseBase {
  kind: 'use_or_play_card';
  cardId?: string;
  skillId?: string;
  selectedCardIds?: string[];
  viewAsCardName?: CardName;
}

// ---------------------------------------------------------------------------
// 3. choose_cards (从自己手牌/装备区选择若干张牌)
// ---------------------------------------------------------------------------

export type ChooseCardsReason =
  | 'discard_phase'
  | 'discard_cost'
  | 'show_card'
  | 'give_cards'
  | 'skill_select'
  | 'custom';

export interface ChooseCardsRequest extends InteractionRequestBase {
  kind: 'choose_cards';
  reason: ChooseCardsReason;
  minCount: number;
  maxCount: number;
  validCardIds: string[];
  zones: ('hand' | 'equip')[];
  sameSuitRequired?: boolean;
  distinctSuitsRequired?: boolean;
}

export interface ChooseCardsResponse extends InteractionResponseBase {
  kind: 'choose_cards';
  selectedCardIds: string[];
}

// ---------------------------------------------------------------------------
// 4. choose_target (选择 1~N 名玩家目标)
// ---------------------------------------------------------------------------

export interface ChooseTargetRequest extends InteractionRequestBase {
  kind: 'choose_target';
  reason: string;
  minTargets: number;
  maxTargets: number;
  validTargetIds: string[];
}

export interface ChooseTargetResponse extends InteractionResponseBase {
  kind: 'choose_target';
  targetIds: string[];
}

// ---------------------------------------------------------------------------
// 5. choose_option (通用选项/是否发动弹窗)
// ---------------------------------------------------------------------------

export interface ChoiceOption {
  id: string;
  labelZh: string;
  descriptionZh?: string;
  disabled?: boolean;
}

export interface ChooseOptionRequest extends InteractionRequestBase {
  kind: 'choose_option';
  reason: string;
  titleZh?: string;
  options: ChoiceOption[];
}

export interface ChooseOptionResponse extends InteractionResponseBase {
  kind: 'choose_option';
  optionId: string;
}

// ---------------------------------------------------------------------------
// 6. card_picker (跨区域选牌面板：拆顺/五谷/破军/魄袭/反馈/寒冰/麒麟)
// ---------------------------------------------------------------------------

export type CardPickerReason =
  | 'dismantle'
  | 'snatch'
  | 'wugu'
  | 'pojun'
  | 'poxi'
  | 'feedback'
  | 'hanbing'
  | 'qilin'
  | 'custom';

export interface CardPickerItem {
  /** Opaque pick identifier (safe for hidden hand cards; never leaks hidden suit/rank). */
  pickId: string;
  faceUp: boolean;
  /** Populated ONLY when faceUp is true. */
  card?: CardInstance;
  disabled?: boolean;
}

export interface CardPickerSection {
  sectionId: string;
  ownerPlayerId?: string;
  zone: 'hand' | 'equip' | 'judge' | 'processing';
  labelZh: string;
  items: CardPickerItem[];
}

export interface CardPickerRequest extends InteractionRequestBase {
  kind: 'card_picker';
  reason: CardPickerReason;
  titleZh: string;
  minSelect: number;
  maxSelect: number;
  /** When true (e.g. 神甘宁 魄袭), all selected cards must have pairwise distinct suits. */
  distinctSuits?: boolean;
  sections: CardPickerSection[];
}

export interface CardPickerResponse extends InteractionResponseBase {
  kind: 'card_picker';
  selectedPickIds: string[];
}

// ---------------------------------------------------------------------------
// 7. choose_general (选将：随机5选1 / 自由点将)
// ---------------------------------------------------------------------------

export interface ChooseGeneralRequest extends InteractionRequestBase {
  kind: 'choose_general';
  draftMode: DraftMode;
  candidateGeneralIds: GeneralId[];
  alreadyPickedByOthers?: GeneralId[];
}

export interface ChooseGeneralResponse extends InteractionResponseBase {
  kind: 'choose_general';
  generalId: GeneralId;
}

// ---------------------------------------------------------------------------
// 8. mulligan (开局免费手气卡)
// ---------------------------------------------------------------------------

export interface MulliganRequest extends InteractionRequestBase {
  kind: 'mulligan';
  currentHand: CardInstance[];
  remainingCount: number;
}

export interface MulliganResponse extends InteractionResponseBase {
  kind: 'mulligan';
  redraw: boolean;
}

// ---------------------------------------------------------------------------
// Discriminated Unions & Mapping Helper
// ---------------------------------------------------------------------------

export type InteractionRequest =
  | PlayPhaseRequest
  | UseOrPlayCardRequest
  | ChooseCardsRequest
  | ChooseTargetRequest
  | ChooseOptionRequest
  | CardPickerRequest
  | ChooseGeneralRequest
  | MulliganRequest;

export type InteractionResponse =
  | PlayPhaseResponse
  | UseOrPlayCardResponse
  | ChooseCardsResponse
  | ChooseTargetResponse
  | ChooseOptionResponse
  | CardPickerResponse
  | ChooseGeneralResponse
  | MulliganResponse;

export type InteractionKind = InteractionRequest['kind'];

export type ResponseForRequest<R extends InteractionRequest> =
  R extends PlayPhaseRequest
    ? PlayPhaseResponse
    : R extends UseOrPlayCardRequest
      ? UseOrPlayCardResponse
      : R extends ChooseCardsRequest
        ? ChooseCardsResponse
        : R extends ChooseTargetRequest
          ? ChooseTargetResponse
          : R extends ChooseOptionRequest
            ? ChooseOptionResponse
            : R extends CardPickerRequest
              ? CardPickerResponse
              : R extends ChooseGeneralRequest
                ? ChooseGeneralResponse
                : R extends MulliganRequest
                  ? MulliganResponse
                  : InteractionResponse;
