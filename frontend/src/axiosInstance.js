
import {
  customerAxios,
  adminAxios,
  publicAxios,
} from "./auth/apiClients";

// Default client is exclusively for customer APIs.
// Administrator components must explicitly use adminAxios.

export {
  customerAxios,
  adminAxios,
  publicAxios,
};

export default customerAxios;
