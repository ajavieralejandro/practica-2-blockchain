/**
 * Despliegue de DelayPayment (rama tutelado) en Sepolia.
 * Se puede sobrescribir con VITE_CONTRACT_ADDRESS / VITE_START_BLOCK en un .env.local.
 */
export const addresses = {
  delayedPayment:
    import.meta.env.VITE_CONTRACT_ADDRESS ||
    "0xee9ba3edb9191e2e994277f235ac1d29351bf41f",
  /** Bloque del deploy (tx 0xf35e4860…d02e): la lectura de eventos empieza aquí. */
  startBlock: Number(import.meta.env.VITE_START_BLOCK) || 12301903,
  chainId: 11155111,
  chainName: "Sepolia",
  explorerUrl: "https://sepolia.etherscan.io",
};

export default addresses;
