require("dotenv").config();
const express = require("express");
const app = express();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
var cors = require("cors");
const port = process.env.PORT || 3000;
app.use(cors());
app.use(express.json());

const admin = require("firebase-admin");
const serviceAccount = require("./firebase_admin_sdk.json");
const stripe = require("stripe")(process.env.SECRET_KEY);

const uri = `mongodb+srv://${process.env.USER_NAME}:${process.env.USER_KEY}@app.759oy5v.mongodb.net/?retryWrites=true&w=majority&appName=app`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const verifyEmail = (req, res, next) => {
  if (req.decoded.email !== req.query.email) {
    return res.status(403).send({ message: "forbidden access" });
  }
  next();
};

const verifyEmailInBody = (req, res, next) => {
  if (req.decoded.email !== req.body.email) {
    return res.status(403).send({ message: "forbidden: email mismatch" });
  }
  next();
};

const verifyToken = async (req, res, next) => {
  const headersToken = req.headers?.authorization;
  if (!headersToken || !headersToken.startsWith("Bearer")) {
    return res.status(401).send({ message: "unauthorize access" });
  }
  const token = headersToken.split(" ")[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  } catch {
    return res.status(401).send({ message: "unauthorize" });
  }
};

async function run() {
  try {
    const database = client.db("waggo");
    const usersCollection = database.collection("users");
    const petsCollection = database.collection("pets");
    const adoptionRequestCollection = database.collection("adoptionRequest");
    const donationCampaignCollection = database.collection("donation");

    // universal user pet data shower

    app.get("/pets", async (req, res) => {
      const { search = "", category = "", page = 1, limit = 9 } = req.query;

      const query = {
        adopted: false,
      };

      if (search) {
        query.name = { $regex: search, $options: "i" };
      }

      if (category) {
        query.category = { $regex: `^${category}$`, $options: "i" };
      }

      const skip = (parseInt(page) - 1) * parseInt(limit);
      const limitInt = parseInt(limit);

      const totalCount = await petsCollection.countDocuments(query);
      const pets = await petsCollection
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitInt)
        .toArray();

      const hasMore = skip + pets.length < totalCount;

      res.send({
        pets,
        hasMore,
      });
    });

    app.get("/pets/:id", async (req, res) => {
      const { id } = req.params;

      const query = { _id: new ObjectId(id) };

      const result = await petsCollection.findOne(query);
      res.send(result);
    });

    // user pet handler
    app.get("/my-pet", verifyToken, verifyEmail, async (req, res) => {
      const email = req.query.email;
      const page = parseInt(req.query.page) || 0;
      const limit = parseInt(req.query.limit) || 10;
      const skip = page * limit;

      const sortBy = req.query.sortBy || "index";
      const order = req.query.order === "desc" ? -1 : 1;

      const query = { email };

      try {
        const result = await petsCollection
          .find(query)
          .sort({ [sortBy]: order })
          .skip(skip)
          .limit(limit)
          .toArray();

        const total = await petsCollection.countDocuments(query);

        res.send({ total, pets: result });
      } catch (error) {
        console.error("Error fetching pets:", error);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });







    app.get("/update", verifyToken, verifyEmail, async (req, res) => {
      const { id } = req.query;
      console.log();
      

      const query = { _id: new ObjectId(id) };

      const result = await petsCollection.findOne(query);
      res.send(result);
    });



    app.get("/update-donation", verifyToken, verifyEmail, async (req, res) => {
      const { id } = req.query;
      console.log();
      

      const query = { _id: new ObjectId(id) };

      const result = await donationCampaignCollection.findOne(query);
      res.send(result);
    });












    app.post("/pets", verifyToken, verifyEmailInBody, async (req, res) => {
      const email = req.body.email;

      const query = email ? { email } : {};
      try {
        const dataCount = (await petsCollection.find(query).toArray()).length;
        const data = req.body;
        data.adopted = false;
        data.index = dataCount + 1;

        const result = await petsCollection.insertOne(data);
        res.status(201).send(result);
      } catch (error) {
        console.error("Error adding pet:", error);
        res.status(500).send({ error: "Failed to add pet" });
      }
    });

    app.delete("/pets", verifyToken, verifyEmail, async (req, res) => {
      const id = req.query.id;
      const query = { _id: new ObjectId(id) };
      const result = await petsCollection.deleteOne(query);
      res.send(result);
    });



    
    app.delete("/donationData", verifyToken, verifyEmail, async (req, res) => {
      const id = req.query.id;
      const query = { _id: new ObjectId(id) };
      const result = await donationCampaignCollection.deleteOne(query);
      res.send(result);
    });

    // pet update
    app.patch(
      "/status/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const id = req.params.id;

        const data = req.body;

        const filter = { _id: new ObjectId(id) };

        const { email, ...fieldsToUpdate } = data;
        if (Object.keys(fieldsToUpdate).length === 0) {
          return res
            .status(400)
            .send({ message: "No valid fields to update." });
        }

        const updateDoc = {
          $set: fieldsToUpdate,
        };

        try {
          const result = await petsCollection.updateOne(filter, updateDoc);
          res.send(result);
        } catch (error) {
          console.error("Update failed:", error);
          res.status(500).send({ message: "Update failed" });
        }
      }
    );

    // adoption req handler
    app.post("/adoption", verifyToken, verifyEmailInBody, async (req, res) => {
      try {
        const { email, petId, ...rest } = req.body;

        if (!email || !petId) {
          return res
            .status(400)
            .send({ message: "Email and petId are required." });
        }

        const query = { email, petId };
        const existingRequest = await adoptionRequestCollection.findOne(query);

        if (existingRequest) {
          return res.status(409).send({
            message: "You have already requested adoption for this pet.",
          });
        }

        const newRequest = {
          email,
          petId,
          status: false,
          ...rest,
          requestedAt: new Date(),
        };

        const result = await adoptionRequestCollection.insertOne(newRequest);
        res.status(201).send(result);
      } catch (error) {
        console.error("Adoption request error:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

    app.get("/adoption", verifyToken, verifyEmail, async (req, res) => {
      const email = req.query.email;
      const result = await adoptionRequestCollection.find({
addedBy: email }).toArray();
      res.send(result);
    });

    app.patch("/adoption",verifyToken,verifyEmail, async (req, res) => {
      const { status, petId } = req.body;
      const id = req.query.id;
      const query = { _id: new ObjectId(id) };
      console.log(status);

      try {
        if (status === true) {
          const updateDoc = {
            $set: { status: true },
          };

          const result = await adoptionRequestCollection.updateOne(
            query,
            updateDoc
          );

          const petCollectionQuery = { _id: new ObjectId(petId) };

          const petData = {
            $set: { adopted: true },
          };

          const exist = await petsCollection.findOne(petCollectionQuery);

          if (exist) {
            await petsCollection.updateOne(petCollectionQuery, petData);
          }

          res.send(result);
        } else if (status === "rejected") {
          const result = await adoptionRequestCollection.deleteOne(query);
          res.send(result);
        } else {
          res.status(400).send({ message: "Invalid status" });
        }
      } catch (error) {
        res.status(500).send({ error: "Server error", details: error.message });
      }
    });

    app.patch(
      "/campaign-status/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const id = req.params.id;

        const data = req.body;

        const filter = { _id: new ObjectId(id) };

        const { email, ...fieldsToUpdate } = data;
        if (Object.keys(fieldsToUpdate).length === 0) {
          return res
            .status(400)
            .send({ message: "No valid fields to update." });
        }

        const updateDoc = {
          $set: fieldsToUpdate,
        };

        try {
          const result = await donationCampaignCollection.updateOne(filter, updateDoc);
          res.send(result);
        } catch (error) {
          console.error("Update failed:", error);
          res.status(500).send({ message: "Update failed" });
        }
      }
    );

    // donation data handler

    app.get("/donation", async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 9;
        const skip = (page - 1) * limit;

        const total = await donationCampaignCollection.countDocuments();
        const donations = await donationCampaignCollection
          .find()
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .toArray();

        const hasMore = skip + donations.length < total;

        res.status(200).json({
          campaigns: donations,
          hasMore,
        });
      } catch (error) {
        console.error("Failed to fetch donation campaigns:", error);
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    app.get("/donation/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await donationCampaignCollection.findOne(query);
      res.send(result);
    });

    // my campaign data handler

    app.get("/my-campaign", verifyToken, verifyEmail, async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 9;
        const skip = (page - 1) * limit;

        const query = { email: req.query.email };
        const total = await donationCampaignCollection.countDocuments();
        const donations = await donationCampaignCollection
          .find(query)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .toArray();

        const hasMore = skip + donations.length < total;

        res.status(200).json({
          campaigns: donations,
          hasMore,
          total,
        });
      } catch (error) {
        console.error("Failed to fetch donation campaigns:", error);
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    // my donation of others pet
    app.get("/my-donation", verifyToken, verifyEmail, async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 9;
        const skip = (page - 1) * limit;

        const query = { email: req.query.email };
        const total = await donationCampaignCollection.countDocuments();
        const donations = await donationCampaignCollection
          .find(query)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .toArray();

        const hasMore = skip + donations.length < total;

        res.status(200).json({
          campaigns: donations,
          hasMore,
          total,
        });
      } catch (error) {
        console.error("Failed to fetch donation campaigns:", error);
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    app.get("/my-donation-id", verifyToken, verifyEmail, async (req, res) => {
      const id = req.query.id;

      const query = { _id: new ObjectId(id) };
      const result = await donationCampaignCollection.findOne(query);
      res.send(result);
    });

    app.patch(
      "/my-campaign-update/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const id = req.params.id;

        const data = req.body;

        const filter = { _id: new ObjectId(id) };

        const { email, ...fieldsToUpdate } = data;
        if (Object.keys(fieldsToUpdate).length === 0) {
          return res
            .status(400)
            .send({ message: "No valid fields to update." });
        }

        const updateDoc = {
          $set: fieldsToUpdate,
        };

        try {
          const result = await donationCampaignCollection.updateOne(
            filter,
            updateDoc
          );
          res.send(result);
        } catch (error) {
          console.error("Update failed:", error);
          res.status(500).send({ message: "Update failed" });
        }
      }
    );

    app.post("/donation", verifyToken, verifyEmailInBody, async (req, res) => {
      const data = req.body;
      data.donner = [];
      data.createdAt = new Date();
      data.status = true;
      const result = await donationCampaignCollection.insertOne(data);
      return res.send(result);
    });

    // my honor donation
    app.get(
      "/my-honor-donation",
      verifyToken,
      verifyEmail,
      async (req, res) => {
        const email = req.query.email.trim();

        if (!email) {
          return res.status(400).json({ message: "Email is required" });
        }

        const result = await donationCampaignCollection
          .find({ "donner.email": email })
          .toArray();

        res.status(200).json(result);
      }
    );

    // PATCH /donation-refund/:id

    app.patch(
      "/donation-refund/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const { id } = req.params;
        const { email } = req.body;

        try {
          const donation = await donationCampaignCollection.findOne({
            _id: new ObjectId(id),
          });

          if (!donation) {
            return res
              .status(404)
              .send({ success: false, message: "Campaign not found." });
          }

          const matchedDonner = donation.donner.find(
            (d) => d.email.trim().toLowerCase() === email.trim().toLowerCase()
          );

          if (!matchedDonner) {
            return res.status(404).send({
              success: false,
              message: "No matching donation found for this email.",
            });
          }

          const refundAmount = matchedDonner.amount;
          const restAmount = donation.donatedAmount - refundAmount;

          const result = await donationCampaignCollection.updateOne(
            { _id: new ObjectId(id) },
            {
              $pull: { donner: { email: matchedDonner.email } },
              $set: { donatedAmount: restAmount },
            }
          );

          if (result.modifiedCount > 0) {
            res.send({
              success: true,
              message: "Donation refunded successfully.",
            });
          } else {
            res.status(404).send({ success: false, message: "Refund failed." });
          }
        } catch (err) {
          console.error(err);
          res.status(500).send({ success: false, message: "Server error." });
        }
      }
    );

    // payment
    app.post(
      "/createPayment-instance",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const { id, amount } = req.body;
        const today = new Date();

        const query = { _id: new ObjectId(id) };
        const isExist = await donationCampaignCollection.findOne(query);
        if (!isExist) {
          return res.status(400).send({ message: "not found" });
        }
        if (isExist.status === false) {
          return res.status(400).send({ message: "this donation is off" });
        }
        const lastDate = new Date(isExist.lastDate);
        if (lastDate < today) {
          return res.status(400).send({
            message: "This donation campaign has expired (last date passed)",
          });
        }

        if (!amount) {
          return res.status(400).send({ message: "Amount is required" });
        }
        const amountInCents = Math.round(amount * 100);

        if (amountInCents < 50) {
          return res
            .status(400)
            .send({ message: "Amount must be at least $0.50 usd" });
        }
        const paymentIntent = await stripe.paymentIntents.create({
          amount: amountInCents,
          currency: "usd",
          automatic_payment_methods: {
            enabled: true,
          },
        });

        console.log(paymentIntent.client_secret);

        res.send({ clientSecret: paymentIntent.client_secret });
      }
    );

    app.patch(
      "/donation-send/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const { id } = req.params;
        const { email, amount } = req.body;
        const data = { email, amount };

        try {
          const donation = await donationCampaignCollection.findOne({
            _id: new ObjectId(id),
          });

          if (!donation) {
            return res
              .status(404)
              .send({ success: false, message: "Campaign not found." });
          }
          const newAmount = donation.donatedAmount + amount;
          const result = await donationCampaignCollection.updateOne(
            { _id: new ObjectId(id) },
            {
              $set: { donatedAmount: newAmount },
              $push: { donner: data },
            }
          );

          if (result.modifiedCount > 0) {
            res.send({
              success: true,
              message: "Donation  successfully.",
            });
          } else {
            res
              .status(404)
              .send({ success: false, message: "donation  failed." });
          }
        } catch (err) {
          console.error(err);
          res.status(500).send({ success: false, message: "Server error." });
        }
      }
    );

    app.post("/user", async (req, res) => {
      const { email, displayName, name } = req.body;

      if (!email) {
        return res.status(404).send({ message: "not find" });
      }

      const user = {
        email,

        role: "user",
        displayName,
        name,
      };

      const existingUser = await usersCollection.findOne({
        email,
      });
      if (!!existingUser) {
        return res.send({
          message: "Login Success",
        });
      }
      const result = await usersCollection.insertOne(user);
      res.send(result);
    });

    app.get("/user-role", verifyToken, verifyEmail, async (req, res) => {
      const email = req.query.email;

      if (!email) {
        return res.status(400).send({ error: "Email is required" });
      }

      const user = await usersCollection.findOne({ email });

      if (!user) {
        return res.status(404).send({ error: "User not found" });
      }

      res.send({ role: user.role });
    });

    app.get("/user/admin", verifyToken, verifyEmail, async (req, res) => {
      const query = { email: req.query.email };

      try {
        const find = await usersCollection.findOne(query);

        if (!find) {
          return res.status(404).send({ error: "User not found" });
        }

        if (find.role !== "admin") {
          return res.status(403).send({ error: "Access denied: Not an admin" });
        }

        const users = await usersCollection.find().toArray();

        if (!users || users.length === 0) {
          return res.status(404).send({ error: "No users found" });
        }

        res.send(users);
      } catch (error) {
        console.error("Error fetching users:", error);
        res.status(500).send({ error: "Internal server error" });
      }
    });



    app.patch(
      "/update-user/admin",
      verifyToken,
      verifyEmail,
      async (req, res) => {
        const { id, email } = req.query;
        const adminQuery = { email };
        console.log(id);

        try {
          const find = await usersCollection.findOne(adminQuery);

          if (!find) {
            return res.status(404).send({ error: "User not found" });
          }

          if (find.role !== "admin") {
            return res
              .status(403)
              .send({ error: "Access denied: Not an admin" });
          }

          const query = { _id: new ObjectId(id) };
          const data = {
            $set: {
              role: "admin",
            },
          };
          const users = await usersCollection.updateOne(query, data);
          res.send(users);
        } catch (error) {
          console.error("Error fetching users:", error);
          res.status(500).send({ error: "Internal server error" });
        }
      }
    );

    app.get("/allPets/admin", verifyToken, verifyEmail, async (req, res) => {
      const { email } = req.query;
      const adminQuery = { email };

      try {
        const find = await usersCollection.findOne(adminQuery);

        if (!find) {
          return res.status(404).send({ error: "User not found" });
        }

        if (find.role !== "admin") {
          return res.status(403).send({ error: "Access denied: Not an admin" });
        }

        const result = await petsCollection.find().toArray();
        res.send(result);
      } catch (error) {
        res
          .status(500)
          .send({ error: "Internal server error", details: error.message });
      }
    });

    app.patch(
      "/pet-status/admin/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        const id = req.params.id;

        const adminQuery = { email: req.body.email };

        const find = await usersCollection.findOne(adminQuery);

        if (!find) {
          return res.status(404).send({ error: "User not found" });
        }

        if (find.role !== "admin") {
          return res.status(403).send({ error: "Access denied: Not an admin" });
        }

        const data = req.body;

        console.log(id);
        const filter = { _id: new ObjectId(id) };

        const { email, ...fieldsToUpdate } = data;
        if (Object.keys(fieldsToUpdate).length === 0) {
          return res
            .status(400)
            .send({ message: "No valid fields to update." });
        }

        const updateDoc = {
          $set: fieldsToUpdate,
        };

        try {
          const result = await petsCollection.updateOne(filter, updateDoc);
          res.send(result);
        } catch (error) {
          console.error("Update failed:", error);
          res.status(500).send({ message: "Update failed" });
        }
      }
    );




    app.get(
      "/all-donation/admin",
      verifyToken,
      verifyEmail,
      async (req, res) => {
        const { email } = req.query;
        const adminQuery = { email };
        try {
          const find = await usersCollection.findOne(adminQuery);

          if (!find) {
            return res.status(404).send({ error: "User not found" });
          }

          if (find.role !== "admin") {
            return res
              .status(403)
              .send({ error: "Access denied: Not an admin" });
          }

          const result = await donationCampaignCollection.find().toArray();
          res.send(result);
        } catch (error) {
          res
            .status(500)
            .send({ error: "Internal server error", details: error.message });
        }
      }
    );



    app.patch(
      "/donation-status/admin/:id",
      verifyToken,
      verifyEmailInBody,
      async (req, res) => {
        console.log(req.body);

        const id = req.params.id;

        const adminQuery = { email: req.body.email };

        const find = await usersCollection.findOne(adminQuery);

        if (!find) {
          return res.status(404).send({ error: "User not found" });
        }

        if (find.role !== "admin") {
          return res.status(403).send({ error: "Access denied: Not an admin" });
        }

        const data = req.body;

        console.log(id);
        const filter = { _id: new ObjectId(id) };

        const { email, ...fieldsToUpdate } = data;
        if (Object.keys(fieldsToUpdate).length === 0) {
          return res
            .status(400)
            .send({ message: "No valid fields to update." });
        }

        const updateDoc = {
          $set: fieldsToUpdate,
        };

        try {
          const result = await donationCampaignCollection.updateOne(
            filter,
            updateDoc
          );
          res.send(result);
        } catch (error) {
          console.error("Update failed:", error);
          res.status(500).send({ message: "Update failed" });
        }
      }
    );






    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("waggo  is running");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
