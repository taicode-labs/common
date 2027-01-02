import { defineLayerPolicy } from '@taicode/common-base/module'

export const coreLayers = defineLayerPolicy({
  store: { uses: [], inputs: ['log', 'env'] },
  config: { uses: ['store'], inputs: ['log', 'env'] },
  client: { uses: ['store', 'config'], inputs: ['log'] },
  service: { uses: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})
