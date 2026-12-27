/** The sentence that sums up a page: what matters in it are the figures. */
export default function Tally({ text }: { text: string }) {
  return <p className="tally">{text.split(/(\d[\d.,]*(?:\s(?:€|kcal))?)/).map((piece, i) => (i % 2 ? <strong key={i}>{piece}</strong> : piece))}</p>;
}
