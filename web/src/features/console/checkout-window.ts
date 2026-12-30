const INVALID_CHECKOUT_LINK =
	"Hot Aisle returned an invalid Stripe checkout link.";
const PAYMENT_REDIRECT_PATH = /^\/r\/[A-Za-z0-9_-]+$/u;

export function checkoutURL(value: unknown) {
	if (typeof value !== "string") {
		throw new Error(INVALID_CHECKOUT_LINK);
	}
	let url: URL;
	try {
		url = new URL(value);
	} catch (cause) {
		throw new Error(INVALID_CHECKOUT_LINK, { cause });
	}
	const stripeCheckout = url.origin === "https://checkout.stripe.com";
	// Credit purchases and rebill setup can return the API's short checkout link.
	const hotAisleCheckout =
		url.origin === "https://admin.hotaisle.app" &&
		PAYMENT_REDIRECT_PATH.test(url.pathname) &&
		!url.search &&
		!url.hash;
	if (!(stripeCheckout || hotAisleCheckout) || url.username || url.password) {
		throw new Error(INVALID_CHECKOUT_LINK);
	}
	return url.href;
}
