import { halfFloats, rainbowTable } from "./rainbow";

const table = halfFloats(rainbowTable());
postMessage(table, { transfer: [table.buffer] });
close();
