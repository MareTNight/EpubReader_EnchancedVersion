import path from 'node:path';
import kuromoji from 'kuromoji';
import { CoreGrammarEngine, type TokenizerLike } from './grammarEngineCore';

export class OfflineGrammarEngine extends CoreGrammarEngine {
  async initTokenizer(kuromojiDictPath: string): Promise<void> {
    if (this.tokenizer) return;
    const normalizedPath = kuromojiDictPath.endsWith(path.sep)
      ? kuromojiDictPath
      : kuromojiDictPath + path.sep;

    const tok = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
      kuromoji.builder({ dicPath: normalizedPath }).build((err, tokenizer) => {
        if (err) reject(err);
        else resolve(tokenizer);
      });
    });
    this.tokenizer = tok as unknown as TokenizerLike;
  }
}
