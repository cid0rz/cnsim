export type Comparator = '>' | '<' | '=' | '==' | '>=' | '≥' | '<=' | '≤' | '!=' | '≠';

export function evaluateComparator(left: number, comp: Comparator, right: number): boolean {
  const l = left | 0;
  const r = right | 0;
  switch (comp) {
    case '>': return l > r;
    case '<': return l < r;
    case '=':
    case '==': return l === r;
    case '>=':
    case '≥': return l >= r;
    case '<=':
    case '≤': return l <= r;
    case '!=':
    case '≠': return l !== r;
    default: return false;
  }
}
