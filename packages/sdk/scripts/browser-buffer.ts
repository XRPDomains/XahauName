import {Buffer} from 'buffer';

// Initialize before the SDK and its dependencies evaluate their byte codecs.
globalThis.Buffer ??= Buffer;
