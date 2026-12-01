// The approved in-app mark is the original GymTraining wordmark.
export default function BrandWordmark({as:Tag='div',className=''}) {
  return <Tag className={['gym-wordmark',className].filter(Boolean).join(' ')}><i aria-hidden="true"/>FORMA</Tag>;
}
