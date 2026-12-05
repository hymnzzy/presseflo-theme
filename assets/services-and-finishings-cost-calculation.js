const SHOPIFY_STOREFRONT_API_URL = `https://${Shopify.shop}/api/2026-04/graphql.json`;
const STOREFRONT_ACCESS_TOKEN = "f658edc313647d6453f53e94ba7b1b6b";
const sinaform = document.querySelector("form#sina-options");
const confirmButton = sinaform.querySelector("#add-to-cart");
const jobField = sinaform.querySelector("#job-name");
const inhouseQuantity = sinaform.querySelector('[data-inhouse]#qty');
const shipCostHolder = sinaform.querySelector('.shipping-estimate');
const shipCostSpan = shipCostHolder.querySelector('span[data-ship-cost]');
const shipZip = shipCostHolder.querySelector("#zips");
var productHashes = null;
var customCosts = {};
var sinacost = 0;
var __packageInfo = "";
var servicescost = 0;
var finishingscost = 0;
var inhousecost = 0;
var __sinaliteData = {};
var _priceAbortCtrl = null;
const priceHolder = sinaform.querySelector("product-price");

var sizeFld = sinaform.querySelector("#size[data-basics]");
var qtyFld = sinaform.querySelector("#qty[data-basics]");

var customQtyCheck = sinaform.querySelector("#custom-qty");
var customSizeCheck = sinaform.querySelector("#custom-size");
var customSizeHolder = sinaform.querySelector(".customSizeHolder");

var customQty = sinaform.querySelector("[name=customQty]");
var customWidth = sinaform.querySelector("[name=customWidth]");
var customHeight = sinaform.querySelector("[name=customHeight]");

var minCustomWidthHeight = sizeFld ? Array.from(sizeFld?.querySelectorAll("option"))
  .map(option => option.innerText.toLowerCase().trim().split("x"))
    .flat().map(option => option.trim() * 1).sort((a,b) => a-b)[0] : null;

Array.from([customWidth, customHeight]).filter(field => field).forEach(field => field.setAttribute("min",minCustomWidthHeight));

customQtyCheck?.addEventListener("change",function(){
  customQty.style.display = this.checked ? "block" : "none";
  customQty.setAttribute("form",this.checked ? "" : "custom");
  qtyFld.parentNode.style.display = !this.checked ? "" : "none";
  return this.checked ? [qtyFld.setAttribute("form", "custom"), customQty.removeAttribute("form"), fetchPrice()]
    : [qtyFld.removeAttribute("form"), customQty.setAttribute("form","custom"), fetchPrice()];
});

customSizeCheck?.addEventListener("change",function(){
  customSizeHolder.style.display = this.checked ? "flex" : "none";
  customWidth.setAttribute("form",this.checked ? "" : "custom");
  customHeight.setAttribute("form",this.checked ? "" : "custom");
  sizeFld.parentNode.style.display = !this.checked ? "" : "none";
  return this.checked ? [sizeFld.setAttribute("form", "custom"), customWidth.removeAttribute("form"), customHeight.removeAttribute("form"), fetchPrice()]
    : [sizeFld.removeAttribute("form"), customWidth.setAttribute("form","custom"), customHeight.setAttribute("form","custom"), fetchPrice()];
});

const gqlQuery = `query product($gqID: ID!) {
  product(id: $gqID) {
    services: metafield(namespace: "additional", key: "servicings") {
      references(first: 50) {
        edges { node {
            ... on Metaobject {
              fields {
                key value
                references(first: 50) {
                  edges { node {
                      ... on Metaobject {
                        fields { key value }
                      }
                  } }
                }
              }
            }
        } }
      }
    }
    finishings: metafield(namespace: "additional", key: "finishings") {
      references(first: 50) {
        edges { node {
            ... on Metaobject {
              fields {
                key value
                references(first: 50) {
                  edges { node {
                      ... on Metaobject {
                        fields { key value }
                      }
                  } }
                }
              }
            }
        } }
      }
    }
  }
}`;

async function getShippingEstimate(packageInfo) {
    if( shipZip.value.replace(/ /g,"").length < 6 ) return;
    const res = await fetch("/apps/manager/shipping-estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packageInfo, postalCode: shipZip.value })
    });

    if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message ?? "Failed to get shipping estimate");
    }

    const { charge } = await res.json();
    shipCostSpan.innerHTML = parseFloat(charge).toFixed(2);
}

shipZip.addEventListener("change",function(){ getShippingEstimate(__packageInfo) });

function formatCurrency(amount) {
  return Intl.NumberFormat(navigator.language, {
    style: "currency",
    currency: Shopify.currency.active,
  }).format(amount);
}

async function getCostData(productId) {
  if (!customCosts[productId]) {
    const gqID = `gid://shopify/Product/${productId}`;
    const response = await fetch(SHOPIFY_STOREFRONT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Storefront-Access-Token": STOREFRONT_ACCESS_TOKEN,
      },
      body: JSON.stringify({
        query: gqlQuery,
        variables: { gqID },
      }),
    });
    const result = await response.json();
    if (!response.ok || result.errors) {
      throw new Error("Failed to fetch data from Shopify Storefront API");
    }
    customCosts[productId] = result.data.product;
  }
  return extractPricingData(customCosts[productId]);
}

function extractPricingData(graphqlData) {
  const pricingData = {};
  const extractOptions = (name, options) => {
    pricingData[name] = {};
    options.forEach((option) => {
      let optionName = option.find((o) => o.key === "name").value,
        set_up_fee =
          JSON.parse(option.find((o) => o.key === "set_up_fee").value).amount *
          1,
        price_per =
          JSON.parse(option.find((o) => o.key === "price_per").value).amount *
          1,
        items = option.find((o) => o.key === "items").value * 1;

      pricingData[name][optionName] = {
        set_up_fee,
        price_per,
        items,
      };
    });
  };

  const serviceEdges = graphqlData?.services?.references?.edges || [];
  serviceEdges.forEach(({ node }) => {
    const fields = node.fields || [];
    const name =
      fields.find((field) => field.key === "name").value || "No name";
    const options =
      fields
        .find((field) => field.key === "options")
        ?.references?.edges?.map((edge) => edge.node.fields) || [];
    extractOptions("Service: " + name, options);
  });

  const finishingEdges = graphqlData?.finishings?.references?.edges || [];
  finishingEdges.forEach(({ node }) => {
    const fields = node.fields || [];
    const name =
      fields.find((field) => field.key === "name").value || "No name";
    const options =
      fields
        .find((field) => field.key === "options")
        ?.references?.edges?.map((edge) => edge.node.fields) || [];
    extractOptions("Finishing: " + name, options);
  });
  return pricingData;
}

if (sinaform.dataset.category != "Roll Labels / Stickers"){
  [sizeFld, qtyFld].filter(core => core).forEach(core => core.addEventListener("change",buildHashes));
}

function buildHashes(){
  var options = Array.from(sinaform.querySelectorAll("[data-basics]")).filter(
    (option) => !["qty", "size"].includes(option.id.toLowerCase())
  );
  options.forEach(option => {
    let values = option.querySelectorAll("option");
    let sizeFldValue = sizeFld.querySelectorAll("option")[sizeFld.selectedIndex].id.toLowerCase();
    let qtyFldValue = qtyFld.querySelectorAll("option")[qtyFld.selectedIndex].id.toLowerCase();

    values.forEach(value => {
      let MD5String = `#${option.id.toLowerCase()}#${value.id.toLowerCase()}#size#${sizeFldValue}#qty#${qtyFldValue}`;
      let MD5Value = MD5(MD5String);

      value.removeAttribute("disabled");
      if(productHashes && productHashes.length > 0 && !productHashes.includes(MD5Value)) value.setAttribute("disabled","disabled");
    })
  });
}

async function fetchPrice() {
  const isCustom = customSizeCheck?.checked || customQtyCheck?.checked;

  sinacost = 0;
  jobField.setAttribute("form", "null");
  confirmButton.removeAttribute("disabled");
  confirmButton.classList.add("loading");
  priceHolder.classList.add("price-loading");

  if (!sinaform.reportValidity()) return jobField.removeAttribute("form");

  let productOptions = Object.fromEntries(new FormData(sinaform));

  if( sinaform.dataset.category == "In House" ) {
    confirmButton.classList.remove("loading");
    sinaform
      .querySelectorAll("[data-customizations], #job-name")
      .forEach((elm) => elm.removeAttribute("form"));
    return finalizePrice();
  }

  if (isCustom) {
    var options = Array.from(sinaform.querySelectorAll("[data-basics],[data-custom]"));
    var pData = {};

    options.forEach(option => {
      pData[option.name] = option.value;
    });

    if(pData.customWidth && pData.customHeight) pData.size = `${pData.customWidth} x ${pData.customHeight}`;
    if(pData.customQty) pData.qty = pData.customQty;
    pData.SINAPLUS = "false";

    delete pData.customQty;
    delete pData.customWidth;
    delete pData.customHeight;
    delete pData['custom-size'];
    delete pData['custom-qty'];
    productOptions = pData;
  } else if (sinaform.dataset.category != "Roll Labels / Stickers") {
    var qty = qtyFld.querySelectorAll("option")[qtyFld.selectedIndex]
      .id.toLowerCase();
    var size = sizeFld.querySelectorAll("option")[sizeFld.selectedIndex]
      .id.toLowerCase();

    var options = Array.from(sinaform.querySelectorAll("[data-basics]")).filter(
      (option) => !["qty", "size"].includes(option.id.toLowerCase())
    );

    options.forEach(
      (option) =>
        (option
          .closest(".sina-option-holder")
          .querySelector("span[data-error]").dataset.error = "")
    );

    var hashes = options.map(
      (option) =>
        `#${option.id.toLowerCase()}#${option
          .querySelectorAll("option")
          [option.selectedIndex].id.toLowerCase()}#size#${size}#qty#${qty}`
    );

    var validHashes = await fetch("/apps/manager/validate-hashes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        hashes,
        product_id: sinaform.dataset.sinaProduct,
      }),
    }).then((data) => data.json());

    validHashes.forEach((valid, i) => {
      if (!valid)
        options[i]
          .closest(".sina-option-holder")
          .querySelector("span[data-error]").dataset.error =
          "Invalid selection for the selected quantity and size.";
    });

    if (!validHashes.reduce((c, h) => c && h, true))
      return [
        confirmButton.classList.remove("loading"),
        confirmButton.setAttribute("disabled", "disabled")
      ];

    productOptions = Object.keys(productOptions).map((key) => {
      let prop = sinaform.querySelector(`[name="${key}"]`);
      return prop.querySelectorAll("option")[prop.selectedIndex]?.dataset?.sinavalue;
    }).filter(option => option);
  } else {
    if(productOptions?.shape === "square") productOptions.length = productOptions.width;
  }

  __sinaliteData = JSON.stringify({
    productId: sinaform.dataset.sinaProduct,
    productOptions
  });

  let postData = {
    id: sinaform.dataset.sinaProduct,
    productOptions,
  };

  jobField.removeAttribute("form");
  if (_priceAbortCtrl) _priceAbortCtrl.abort();
  _priceAbortCtrl = new AbortController();
  try {
    const res = await fetch("/apps/manager/get-sina-price", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(postData),
      signal: _priceAbortCtrl.signal,
    });
    const data = await res.json();
    sinacost = data.price * 1;
    __packageInfo = data.__packageInfo;
    confirmButton.classList.remove("loading");
    sinaform
      .querySelectorAll("[data-customizations], #job-name")
      .forEach((elm) => elm.removeAttribute("form"));
    finalizePrice();
  } catch (err) {
    if (err.name !== "AbortError") throw err;
  }
}

async function finalizePrice() {
  priceHolder.classList.add("price-loading");
  servicescost = 0;
  finishingscost = 0;

  const isCustom = customSizeCheck?.checked || customQtyCheck?.checked;

  let quantity = sinaform.elements['customQty']?.value ?? sinaform.elements.qty?.value;
  let productId = sinaform.dataset.product;
  let customizationsCostChart = await getCostData(productId, quantity);
  let customizationsCost = 0;

  if( inhouseQuantity ){
    let selectedVariant = sinaform.dataset.variant;
    selectedVariant = __variants.find((variant) =>
      variant.option1 == sinaform.querySelector('[data-inhouse="option1"]').value
      && variant.option2 == sinaform.querySelector('[data-inhouse="option2"]').value
      && variant.option3 == sinaform.querySelector('[data-inhouse="option3"]').value
    );
    sinaform.dataset.variant = selectedVariant?.id || sinaform.dataset.variant;
    inhousecost = (selectedVariant.price / 100);
  }

  sinaform
    .querySelectorAll("[data-customizations]")
    .forEach((customization) => {
      let thisAddonCost = sinaform.querySelector(
        "addon-cost[name='" + customization.name + "']"
      );
      let customizationCosts =
        customizationsCostChart[customization.name][customization.value];
      let scaleFactor = Math.ceil(quantity / customizationCosts.items);
      let customizationCost =
        customizationCosts.set_up_fee +
        customizationCosts.price_per * scaleFactor;
      thisAddonCost.innerHTML = `Adds ${formatCurrency(
        customizationCost
      )} to the cost`;

      if (customization.dataset.customizations == "services")
        servicescost += customizationCost;
      else finishingscost += customizationCost;
    });

  await getShippingEstimate(__packageInfo);
  document.querySelectorAll(
    ".product-details [ref=\"priceContainer\"] .price"
  ).forEach(priceElm => priceElm.innerHTML = formatCurrency(sinacost + inhousecost + servicescost + finishingscost));
  priceHolder.classList.remove("price-loading");
}

["change", "keyup"].forEach(evt => 
    jobField.addEventListener(evt, function () {
        jobField.setCustomValidity('');
        if (jobField.value && !jobField.value.match(jobField.dataset.pattern)) {
            jobField.setCustomValidity('Invalid character. Please use alphabets, numbers, dashes (-) and underscores (_) only');
            return jobField.reportValidity();
        }
    })
);

function debounce(fn, ms) { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); }; }
const debouncedFetchPrice = debounce(fetchPrice, 300);

sinaform
  .querySelectorAll("input[data-basics], select[data-basics]")
  .forEach((option) => option.addEventListener("change", debouncedFetchPrice));

if(customQty) customQty.addEventListener("change",debouncedFetchPrice);
if(customHeight) customHeight.addEventListener("change",debouncedFetchPrice);
if(customWidth) customWidth.addEventListener("change",debouncedFetchPrice);

sinaform
  .querySelectorAll("[data-customizations]")
  .forEach((customization) =>
    customization.addEventListener("change", finalizePrice)
  );

confirmButton.addEventListener("click", function (e) {
  e.preventDefault();

  jobField.setCustomValidity('');

  if( jobField.value && !jobField.value.match(jobField.dataset.pattern) ){
    jobField.setCustomValidity('Invalid character. Please use alphabets, numbers, dashes (-) and underscores (_) only');
    return jobField.reportValidity();
  }

  if (!sinaform.reportValidity()) return;

  jobField.setAttribute("form", "null");

  sinaform
    .querySelectorAll("[data-customizations]")
    .forEach((customization) =>
      customization.setAttribute("form", customization.dataset.customizations)
    );

  /* Build 

  /** Build order lineitems */
  let lineItems = new Array();

  /** Build basic product */
  let lineItem = {
    variantId: `gid://shopify/ProductVariant/${sinaform.dataset.variant}`,
    quantity: (sinaform.elements['customQty']?.value ?? sinaform.elements.qty?.value) * 1,
    generatePriceOverride: true,
    priceOverride: {
      amount: (Math.round(((sinacost + inhousecost) * 100) / (sinaform.elements['customQty']?.value ?? sinaform.elements.qty?.value)) / 100) + servicescost + finishingscost,
      currencyCode: Shopify.currency.active,
    },
    requiresShipping: true,
    customAttributes: Array.from(sinaform.elements).reduce(
      (a, elm) => {
        if(elm.name) a.push({
          key: elm.name.replace("Service: ", ""),
          value: elm.value,
        });
        return a;
      },
      [
        { key: "Job", value: jobField.value },
        { key: "__sinaliteProduct", value: "true" },
        { key: "__sinaliteData", value: __sinaliteData },
        { key:"__packageInfo", value:__packageInfo }
      ]
    ),
  };
  /** Build Services Product */
  let services = Array.from(document.forms.services.elements).reduce(
    (a, elm) => {
      a.push({ key: elm.name.replace("Service: ", ""), value: elm.value });
      return a;
    },
    []
  );
  if (services.length) {
    lineItem.customAttributes.push({
      key: "Services",
      value: services
    });
    lineItems.push({
      title: `Services`,
      quantity: 1,
      requiresShipping: false,
      customAttributes: services,
      originalUnitPriceWithCurrency: {
        amount: servicescost,
        currencyCode: Shopify.currency.active,
      },
    });
  }
  /** Build Finishings Product */
  let finishings = Array.from(document.forms.finishings.elements).reduce(
    (a, elm) => {
      a.push({ key: elm.name.replace("Finishing: ", ""), value: elm.value });
      return a;
    },
    []
  );
  if (finishings.length) {
    lineItem.customAttributes.push({
      key: "Finishings",
      value: finishings
    });
    lineItems.push({
      title: `Finishings`,
      quantity: 1,
      requiresShipping: false,
      customAttributes: finishings,
      originalUnitPriceWithCurrency: {
        amount: finishingscost,
        currencyCode: Shopify.currency.active,
      },
    });
  }
  /** End order lineitems */

  /** Build Order Payload */
  /* let orderData = {
    customerId: `gid://shopify/Customer/${sinaform.dataset.customer}`,
    lineItems,
  }; */

  lineItem.customAttributes.push({
    key: "__finalPrice",
    value: [
      {key:"sinacost",value:sinacost},
      {key:"inhousecost",value:inhousecost},
      {key:"servicescost",value:servicescost},
      {key:"finishingscost",value:finishingscost}
    ]
  });

  let cartData = {
    items: [{
      quantity: 1,
      id: sinaform.dataset.variant,
      properties: lineItem.customAttributes.reduce((a,prop) => {
        a[prop.key] = prop.value;
        return a;
      },{})
    }]
  };

  confirmButton.setAttribute("disabled","disabled");
  confirmButton.classList.add("loading");

  fetch(window.Shopify.routes.root + 'cart/add.js', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(cartData)
  })
  .then(async (response) => {
    confirmButton.classList.remove("loading");
    confirmButton.classList.add("added");
    return location.href = "/cart";
  })
  .catch((error) => console.error('Error:', error) )
});

document.addEventListener("DOMContentLoaded",async function () {
  if( sinaform.dataset.category != "Roll Labels / Stickers" ) {
    await fetch("/apps/manager/get-product-hashes/"+sinaform.dataset.sinaProduct)
      .then(hashes => hashes.json())
      .then(hashes => productHashes = hashes)
      .then(() => buildHashes());
  }
  return fetchPrice();
})