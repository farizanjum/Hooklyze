import { CompanyMark } from "./CompanyMark";
import "./product-identity.css";

function domainOf(address) {
  try {
    return new URL(address).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

/** Display a context returned by /api/site or a manually described product. */
export function ProductIdentity({ product, compact = false, className = "" }) {
  const domain = domainOf(product?.url);
  const name = product?.productName?.trim() || product?.name?.trim() || domain || "Your product";
  return (
    <span className={`product-identity${compact ? " product-identity--compact" : ""} ${className}`.trim()}>
      <CompanyMark product={product} className="product-identity__mark" />
      <span className="product-identity__copy">
        <strong className="product-identity__name">{name}</strong>
        {!compact && domain && domain !== name && <small className="product-identity__domain">{domain}</small>}
      </span>
    </span>
  );
}
