const SHOPIFY_STOREFRONT_API_URL = `https://${Shopify.shop}/api/2025-04/graphql.json`;
const STOREFRONT_ACCESS_TOKEN = "f658edc313647d6453f53e94ba7b1b6b";
const APP_HOST = "https://presseflo-shopify-manager.onrender.com";

const googleForm = document.getElementById("google-sheet-options");
const confirmButton = googleForm.querySelector("#add-to-cart");
const jobField = googleForm.querySelector("#job-name");
const template = document.getElementById("google-options-holder");
const shipCostHolder = googleForm.querySelector('.shipping-estimate');
const shipCostSpan = shipCostHolder.querySelector('span[data-ship-cost]');
const shipZip = shipCostHolder.querySelector("#zips");

var customCosts = {};
var googlecost = 0;
var servicescost = 0;
var finishingscost = 0;
var __productInfo = {};
var __packageInfo = "";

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
    const res = await fetch(APP_HOST+"/shipping-estimate", {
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
      console.error("GraphQL Error:", result.errors || result);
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

async function finalizePrice() {
  servicescost = 0;
  finishingscost = 0;

  let basicOpts = googleForm.querySelectorAll("[data-basics]");
  let selectedOption = null;

  basicOpts.forEach(option => {
    selectedOption = __productInfo.options.filter((_option) => _option[option.name] == option.value)[0];
  });

  googlecost = selectedOption.meta.price;

  let quantity = googleForm.elements.qty.value;
  let productId = googleForm.dataset.product;
  let customizationsCostChart = await getCostData(productId);
  let customizationsCost = 0;

  googleForm
    .querySelectorAll("[data-customizations]")
    .forEach((customization) => {
      let thisAddonCost = googleForm.querySelector(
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
  ).forEach(priceElm => priceElm.innerHTML = formatCurrency(googlecost + servicescost + finishingscost));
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

confirmButton.addEventListener("click", function (e) {
  e.preventDefault();

  jobField.setCustomValidity('');

  if( !jobField.value.match(jobField.dataset.pattern) ){
    jobField.setCustomValidity('Invalid character. Please use alphabets, numbers, dashes (-) and underscores (_) only');
    return jobField.reportValidity();
  }

  if (!googleForm.reportValidity()) return;

  googleForm
    .querySelectorAll("[data-customizations]")
    .forEach((customization) =>
      customization.setAttribute("form", customization.dataset.customizations)
    );

  /* Build */

  let basicOpts = googleForm.querySelectorAll("[data-basics]");
  let selectedOption = null;

  basicOpts.forEach(option => {
    selectedOption = __productInfo.options.filter((_option) => _option[option.name] == option.value)[0];
  });
  __packageInfo = Object.entries(selectedOption.meta).reduce((a,[k,v]) => {
    if(k!="price") a[k] = v;
    return a;
  },{});

  /** Build order lineitems */
  let lineItems = new Array();

  /** Build basic product */
  let lineItem = {
    variantId: `gid://shopify/ProductVariant/${googleForm.dataset.variant}`,
    quantity: googleForm.elements.qty.value * 1,
    generatePriceOverride: true,
    priceOverride: {
      amount: Math.round(googlecost * 100 / googleForm.elements.qty.value) / 100,
      currencyCode: Shopify.currency.active,
    },
    requiresShipping: true,
    customAttributes: Array.from(googleForm.elements).reduce(
      (a, elm) => {
        if(elm.name) a.push({
          key: elm.name.replace("Service: ", ""),
          value: elm.value,
        });
        return a;
      },
      [
        { key: "Job", value: jobField.value },
        { key: "__googleProduct", value: "true" },
        { key:"__packageInfo", value: __packageInfo }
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
  let orderData = {
    customerId: `gid://shopify/Customer/${googleForm.dataset.customer}`,
    lineItems,
  };

  lineItem.customAttributes.push({
    key: "__finalPrice",
    value: [
      {key:"googlecost",value:googlecost},
      {key:"servicescost",value:servicescost},
      {key:"finishingscost",value:finishingscost}
    ]
  });

  let cartData = {
    items: [{
      quantity: 1,
      id: googleForm.dataset.variant,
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
    confirmButton.classList.toggle("loading");
    confirmButton.classList.toggle("added");
    return location.href = "/cart";
  })
  .catch((error) => console.error('Error:', error) );
});

async function googleProductInit(product,google_sheet_app_version) {
    let {optionList,options} = await fetch(`https://script.google.com/macros/s/${google_sheet_app_version}/exec?product=${product}`)
        .then(data => data.json());

    document.querySelector(".priceContainer .price").textContent = 
        "$" + Math.min(...options.map(option => option.meta.price)).toFixed(2);
    
    const firstElement = googleForm.children[0];

    Object.entries(optionList).forEach(([title, optionValues]) => {
        let clone = template.content.cloneNode(true);

        clone.querySelector("label").textContent = title;
        clone.querySelector("label").setAttribute("for",String(title).toLowerCase().replace(/ /g,"_"));

        clone.querySelector("select").id = String(title).toLowerCase().replace(/ /g,"_");
        clone.querySelector("select").setAttribute("name",title);

        optionValues.forEach((value, index) => {
            let option = document.createElement("option");
            option.value = value;
            option.textContent = String(value).toUpperCase();
            if(!index) option.setAttribute("selected","selected");
            clone.querySelector("select").appendChild(option);
        });

        googleForm.insertBefore(clone,firstElement);
    });

    googleForm
        .querySelectorAll("input[data-basics], select[data-basics], select[data-customizations]")
        .forEach((option) => option.addEventListener("change", finalizePrice));

    __productInfo = { optionList, options };
    return finalizePrice();
}