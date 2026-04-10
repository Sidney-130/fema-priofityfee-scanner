export type Protocol =
  | "jupiter"
  | "raydium"
  | "orca"
  | "nft"
  | "pumpfun"
  | "openbook"
  | "system"
  | "token";

export interface ProtocolInfo {
  name: string;
  description: string;
  programIds: string[];
}

export const PROTOCOLS: Record<Protocol, ProtocolInfo> = {
  jupiter: {
    name: "Jupiter Aggregator",
    description: "Token swaps via Jupiter V6",
    programIds: [
      "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", // Jupiter V6
      "JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB",  // Jupiter V4
    ],
  },

  raydium: {
    name: "Raydium",
    description: "Swaps and liquidity on Raydium AMM / CLMM",
    programIds: [
      "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", // Raydium AMM V4
      "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", // Raydium CLMM
      "5quBtoiQqxF9Jv6KYKctB59NT3gtJD2Y65kdnB1Uev3h", // Raydium AMM V5
    ],
  },

  orca: {
    name: "Orca Whirlpools",
    description: "Swaps on Orca concentrated liquidity pools",
    programIds: [
      "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",  // Orca Whirlpool
      "9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP", // Orca V1
    ],
  },

  nft: {
    name: "NFT / Metaplex",
    description: "NFT mints, transfers, and metadata via Metaplex",
    programIds: [
      "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s",  // Token Metadata
      "cndy3Z4yapfJBmL3ShUp5exZKqR3z33thTzeNMm2gRZ",  // Candy Machine V3
      "CndyV3LdqHUfDLmd1X2Rxm9e6CFBe8F6Qkx6kWX6YMEZ", // Candy Machine V2
      "hausS13jsjafwWwGqZTUQRmWyvyxn9EQpqMwV1PBBmk",  // Auction House
    ],
  },

  pumpfun: {
    name: "Pump.fun",
    description: "Token launches and trades on Pump.fun",
    programIds: [
      "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",  // Pump.fun program
    ],
  },

  openbook: {
    name: "OpenBook",
    description: "Order book trading on OpenBook (formerly Serum)",
    programIds: [
      "srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX",  // OpenBook V1
      "opnb2LAfJYbRMAHHvqjCwQxanZn7n734bNfWLcQnB8c",  // OpenBook V2
    ],
  },

  system: {
    name: "System Program",
    description: "SOL transfers and basic account operations",
    programIds: [
      "11111111111111111111111111111111",               // System Program
    ],
  },

  token: {
    name: "Token Program",
    description: "SPL token transfers and token account operations",
    programIds: [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",  // Token Program
      "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",  // Token 2022
      "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJe1bj",  // Associated Token Program
    ],
  },
};

export function getProtocolProgramIds(protocol: Protocol): string[] {
  return PROTOCOLS[protocol].programIds;
}

export function detectProtocol(programIds: string[]): Protocol | null {
  const idSet = new Set(programIds);

  for (const [protocol, info] of Object.entries(PROTOCOLS) as [Protocol, ProtocolInfo][]) {
    if (info.programIds.some((id) => idSet.has(id))) {
      return protocol;
    }
  }

  return null;
}
