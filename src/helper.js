// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// helper.js -- decode the candidates of a pass: here, or in a worker for a ParallelDecoder.
//
// Messages to a worker:   {id, spectrum, context}     what all candidates of pass id need
//                         {id, first, list}           some of them, the first one is number first
// It answers the second:  {id, first, results}
import {Callsigns} from './callsigns.js';
import {decodeCandidate} from './candidate.js';

/** list: {freq, time, noise} of each candidate, see decodeCandidate */
export const decodeCandidates = (spectrum, list, context) => list.map(({freq, time, noise}) => decodeCandidate(spectrum, freq, time, noise, context));

/** Makes this worker a helper of a ParallelDecoder. port: self in a browser, parentPort in Node.js */
export function startHelper(port) {
  const calls = new Callsigns();           // empty: what a message is does not depend on the callsigns, only its text
  let pass = null;
  port.onmessage = ({data: {id, spectrum, context, first, list}}) => {
    if (spectrum) pass = {spectrum, context: {...context, calls}};
    else port.postMessage({id, first, results: decodeCandidates(pass.spectrum, list, pass.context)});
  };
}
