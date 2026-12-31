declare module 'sherpa-onnx-node' {
  const sherpa: {
    OfflineTts: { createAsync(config: object): Promise<any> };
    OfflineRecognizer: { createAsync(config: object): Promise<any> };
    Vad: new (config: object, seconds: number) => any;
  };
  export default sherpa;
}
