declare module 'sherpa-onnx-node' {
  const sherpa: { OfflineTts: { createAsync(config: object): Promise<any> } };
  export default sherpa;
}
