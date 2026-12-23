type Props = { class?: string; text?: string; title?: string; type?: string; href?: string; on?: () => void }

/** A small element builder. Page text only ever goes in as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props = {}, ...children: (Node | null)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (props.class) node.className = props.class
  if (props.text !== undefined) node.textContent = props.text
  if (props.title) node.title = props.title
  if (props.type) node.setAttribute('type', props.type)
  if (props.href) node.setAttribute('href', props.href)
  if (props.on) node.addEventListener('click', props.on)
  node.append(...children.filter((c): c is Node => c !== null))
  return node
}
export const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
