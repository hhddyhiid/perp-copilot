/**
 * Builds the *real* Phoenix instruction for an approved order.
 *
 * The prototype stops one step short of signing: order construction needs a
 * funded Phoenix trader account (PDA) with collateral, which the demo wallet
 * does not have. Everything up to the wire is real - Rise SDK metadata, order
 * packet sizing, account list, program id - and the resulting instruction is
 * shown in the dashboard and can be simulated against a Phoenix-enabled fork.
 * Flipping `LIVE=true` and funding a trader account is the only remaining step.
 */

import type { Side } from '../types.js';

export type PhoenixOrder = {
  ok: boolean;
  programId?: string;
  accountCount?: number;
  dataBase64?: string;
  dataBase58?: string;
  baseLots?: number;
  note: string;
};

type KitAccount = { address: string; role: number | string };

function roleToFlags(role: number | string): { isSigner: boolean; isWritable: boolean } {
  // @solana/kit AccountRole: 0 readonly, 1 writable, 2 readonlySigner, 3 writableSigner
  if (typeof role === 'string') {
    const r = role.toLowerCase();
    return { isSigner: r.includes('signer'), isWritable: r.includes('writable') };
  }
  return { isSigner: role === 2 || role === 3, isWritable: role === 1 || role === 3 };
}

/**
 * Converts a @solana/kit instruction into the shape a web3.js Transaction needs,
 * so the same bytes can be signed by either stack.
 */
export function kitInstructionToRaw(ix: { programAddress: string; accounts?: KitAccount[]; data?: Uint8Array }): {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
} {
  const keys = (ix.accounts ?? []).map((a) => ({ pubkey: a.address, ...roleToFlags(a.role) }));
  const data = ix.data ? Buffer.from(ix.data) : Buffer.alloc(0);
  return { programId: ix.programAddress, keys, data: data.toString('base64') };
}

export async function buildPhoenixOrder(input: {
  authority: string;
  symbol: string;
  side: Side;
  sizeBase: number;
  orderType: 'market' | 'limit';
  limitPrice?: number;
  priceForOrder?: number;
}): Promise<PhoenixOrder> {
  try {
    const rise = await import('@ellipsis-labs/rise');
    const client = rise.createPhoenixClient({
      apiUrl: process.env.PHOENIX_API_URL ?? 'https://perp-api.phoenix.trade',
      rpcUrl: process.env.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com',
    });
    await client.exchange.ready();
    const Side = rise.Side;
    const sideValue = input.side === 'long' ? Side.Bid : Side.Ask;
    const baseUnits = input.sizeBase.toFixed(6);

    const packet =
      input.orderType === 'limit' && input.limitPrice !== undefined
        ? await client.orderPackets.buildLimitOrderPacket({
            symbol: input.symbol,
            side: sideValue,
            priceUsd: input.limitPrice.toFixed(2),
            baseUnits,
          } as never)
        : await client.orderPackets.buildMarketOrderPacket({ symbol: input.symbol, side: sideValue, baseUnits } as never);

    const ix =
      input.orderType === 'limit'
        ? await client.ixs.buildPlaceLimitOrder({
            authority: input.authority,
            symbol: input.symbol,
            orderPacket: packet,
            traderPdaIndex: 0,
            traderSubaccountIndex: 0,
          } as never)
        : await client.ixs.buildPlaceMarketOrder({
            authority: input.authority,
            symbol: input.symbol,
            orderPacket: packet,
            traderPdaIndex: 0,
            traderSubaccountIndex: 0,
          } as never);

    const raw = kitInstructionToRaw(ix as unknown as { programAddress: string; accounts?: KitAccount[]; data?: Uint8Array });
    const baseLots = Number((packet as { numBaseLots?: bigint | string }).numBaseLots ?? 0);
    client.dispose?.();
    return {
      ok: true,
      programId: raw.programId,
      accountCount: raw.keys.length,
      dataBase64: raw.data,
      baseLots,
      note: `Phoenix ${input.orderType} order instruction: ${raw.keys.length} accounts, ${Buffer.from(raw.data, 'base64').length} bytes of instruction data.`,
    };
  } catch (err) {
    return { ok: false, note: `Phoenix SDK unavailable or order could not be built: ${(err as Error).message}` };
  }
}
