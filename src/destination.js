// A destination marker is display metadata, separate from the routing code.
// Next Day Air Early is the one service printed with a large "1+" beside it
// (owner, 2026-12-10): the bank calls it EAM, a label calls it EARLY 1+.
export function formatDestinationLabel(serviceLabel, destinationModifier) {
  if (destinationModifier === 'EAM') return `${serviceLabel} Early 1+`;
  return destinationModifier ? `${serviceLabel} ${destinationModifier}` : serviceLabel;
}
