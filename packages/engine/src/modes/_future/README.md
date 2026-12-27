# Future Mode Plugins (2~8 Players)

The core engine (`SeatRing`, `EventBus`, `ModifierEngine`, `StateProjector`, `GameModePlugin`) is natively built for 2~8 players. Future game modes drop in here by implementing `GameModePlugin` from `../types.js` and registering via `registerGameMode()`:

- `doudizhu-3p.ts`: 3-player Landlord vs 2 Peasants (`landlord` +1 maxHp/hp, `feiyang`/`bahu` extra skills, peasant team victory & death draw/heal choice).
- `rank-2v2.ts`: 4-player 2v2 Ranked (`team_a` vs `team_b`, `canSeeHand` enabled for allies, seat 1/4 vs 2/3, seat 1 turn-1 draw-1 balance).
- `identity-5to8.ts`: 5~8-player Classic Identity (`lord` +1 maxHp/hp, `loyalist`, `rebel`, `spy`, killer reward +3 cards for rebels, lord kills loyalist discard-all penalty).
