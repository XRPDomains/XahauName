# Network & deployment

The following public values come from the selected app network and deployment configuration. Inspect the treasury on the explorer to compare the current installed chain. This page is a configuration reference, not a live RPC status check.

## Selected deployment

{{deployment}}

## Verify the installed Hooks

Open the treasury account on XahauWin and compare the namespace and installed `HookHash` values with the tables on this page. Slot numbers show execution order, starting at zero. Open a hash to inspect that Hook on the same network. A hash identifies the Hook code, while the [protocol specification](../SPEC.md) defines what each handler does.

{{hooks}}

## Change network deliberately

In the SDK, `resolveNetworkConfig({network: 'mainnet'})` and `resolveNetworkConfig({network: 'testnet'})` select the bundled deployment for that network. An integration can supply a reviewed deployment override after a Hook upgrade.

Check the network shown in the app before connecting your wallet. The app verifies the Xahau network and deployed Hooks when it connects.

Source: [deployment manifests](https://github.com/XRPDomains/XahauName/tree/main/deployments) and [network configuration](https://github.com/XRPDomains/XahauName/blob/main/docs/NETWORKS.md).
