import type { ProviderId } from './providers'

/** What each kind of model is for: thinking, hearing or speaking. */
export type ModelKind = 'ia' | 'oido' | 'voz'
export interface LocalModel {
  kind: ModelKind
  /** For `ia`, the engine that has it. */
  provider?: ProviderId
  /** As its engine calls it, or the file. */
  id: string
  /** 0 when the engine does not say. */
  bytes: number
  /** On this computer. The rest can be downloaded. */
  ready: boolean
  active: boolean
  removable: boolean
  /** It can only talk: the functions of JARVIS are not for it. */
  onlyTalks?: boolean
}

/** Ollama models worth offering: they can use tools and answer without thinking for a while first. Any other can be typed. */
export const SUGGESTED: Record<string, number> = { 'llama3.2:1b': 1.32e9, 'qwen2.5:3b': 1.93e9, 'ministral-3:3b': 2.95e9, 'qwen2.5:7b': 4.68e9, 'ministral-3:8b': 6.02e9 }

interface SpeechModel { kind: 'oido' | 'voz'; label: string; url: string; bytes: number; sha256: string; /** Of the .json that goes with each voice. */ config?: string }
const whisper = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/'
/** Not a newer version: its voices need a Piper that is not the one in the container, which stops with them. */
const piper = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/'

/** The speech models that JARVIS can use, by file. The first of each kind comes with the container, and so does ald. */
export const SPEECH: Record<string, SpeechModel> = {
  'ggml-base-q5_1.bin': { kind: 'oido', label: 'Base', url: whisper + 'ggml-base-q5_1.bin', bytes: 59707625, sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898' },
  'ggml-tiny-q5_1.bin': { kind: 'oido', label: 'Mínimo', url: whisper + 'ggml-tiny-q5_1.bin', bytes: 32152673, sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7' },
  'ggml-small-q5_1.bin': { kind: 'oido', label: 'Pequeño', url: whisper + 'ggml-small-q5_1.bin', bytes: 190085487, sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb' },
  'ggml-large-v3-turbo-q5_0.bin': { kind: 'oido', label: 'Grande', url: whisper + 'ggml-large-v3-turbo-q5_0.bin', bytes: 574041195, sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2' },
  'es_ES-davefx-medium.onnx': { kind: 'voz', label: 'Español, Dave', url: piper + 'es/es_ES/davefx/medium/es_ES-davefx-medium.onnx', bytes: 63201294, sha256: '6658b03b1a6c316ee4c265a9896abc1393353c2d9e1bca7d66c2c442e222a917', config: '0e0dda87c732f6f38771ff274a6380d9252f327dca77aa2963d5fbdf9ec54842' },
  'es_MX-ald-medium.onnx': { kind: 'voz', label: 'Español de México, Ald', url: piper + 'es/es_MX/ald/medium/es_MX-ald-medium.onnx', bytes: 63201294, sha256: '019b3803293c93e34a206dd2e53a3889209a514e786fd7144f7b70196c579b63', config: 'efab736e62e5321dd5d063d1b46e63c59ce655419816355b81d025c1a8d6b03c' },
  'es_ES-sharvard-medium.onnx': { kind: 'voz', label: 'Español, Sharvard', url: piper + 'es/es_ES/sharvard/medium/es_ES-sharvard-medium.onnx', bytes: 76733615, sha256: '40febfb1679c69a4505ff311dc136e121e3419a13a290ef264fdf43ddedd0fb1', config: '7438c9b699c72b0c3388dae1b68d3f364dc66a2150fe554a1c11f03372957b2c' },
  'es_AR-daniela-high.onnx': { kind: 'voz', label: 'Español de Argentina, Daniela', url: piper + 'es/es_AR/daniela/high/es_AR-daniela-high.onnx', bytes: 114199011, sha256: '7ceb1fc0dab349418c5b54a639ae9ee595212d7c9ea422220d8419163d5cc985', config: 'aedbf69647e1d754c62ecf8e0366ca5f16af3e768e3c6b5329af6eb6bde3852b' },
  'ca_ES-upc_ona-medium.onnx': { kind: 'voz', label: 'Catalán, Ona', url: piper + 'ca/ca_ES/upc_ona/medium/ca_ES-upc_ona-medium.onnx', bytes: 63201294, sha256: 'fdb652db8c11a4475527346cf3241cb064d1ba393cf370f3f2ec09a872d118fd', config: '7f76acc9c06f4eda9e6aef2997b75782d97855aab48d4b401eb956a6e655eddc' },
  'en_GB-cori-medium.onnx': { kind: 'voz', label: 'Inglés británico, Cori', url: piper + 'en/en_GB/cori/medium/en_GB-cori-medium.onnx', bytes: 63531379, sha256: '1899f98e5fb8310154f3c2973f4b8a929ba7245e722b3d3a85680b833d95f10d', config: 'e262c16d7f192f69d4edd6b4ef8a5915379e67495fcc402f1ab15eeb33da3d36' },
  'en_US-john-medium.onnx': { kind: 'voz', label: 'Inglés de Estados Unidos, John', url: piper + 'en/en_US/john/medium/en_US-john-medium.onnx', bytes: 63531379, sha256: '789c6c875726e627ddee93d51d8727859abe9c091c3d141591f4b83c2072e988', config: 'af60f177b6b550f3d7a302720c0fb89e7f94a82b5dca464775ef63b1c69ba09a' },
}
